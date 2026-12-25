#!/usr/bin/env node
// OpenChamber RU installer — core patcher (Node.js, cross-platform).
//
// Usage:
//   node patch/openchamber-ru-patch.mjs install <assetsDir>
//   node patch/openchamber-ru-patch.mjs uninstall <assetsDir>
//
// <assetsDir> is the directory that contains the web UI JS chunks, e.g.
//   Windows: <install>\resources\web-dist\assets
//   Linux:   <unpacked AppImage>\squashfs-root\resources\web-dist\assets
//
// The patcher works on the minified bundles produced by vite:
//   - the i18n runtime chunk (LOCALES, LOCALE_LABEL_KEYS,
//     normalizeLocale, dictionary loader chain; up to v2.1 in
//     useAppFontEffects-*.js, since v2.2 in the app entry chunk)
//   - <locale>-*.js           -> per-locale dictionaries (without ru by default)
//   - ru-ruinstaller.js       -> bundled here, copied into assets by install

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RUSSIAN_NAME = 'ru-ruinstaller.js';
const RUSSIAN_LABEL_KEY = 'common.language.russian';

// Native name of "Russian" as shown inside each locale's language picker.
const RUSSIAN_PER_LOCALE = {
  en: 'Russian',
  de: 'Russisch',
  es: 'Ruso',
  fr: 'Russe',
  ja: 'ロシア語',
  ko: '러시아어',
  pl: 'Rosyjski',
  'pt-BR': 'Russo',
  tr: 'Rusça',
  uk: 'Російська',
  'zh-CN': '俄语',
  'zh-TW': '俄語',
  ar: 'الروسية',
  he: 'רוסית',
  nl: 'Russisch',
  it: 'Russo',
  gl: 'Ruso',
};

function log(msg) {
  console.log(`[ru-installer] ${msg}`);
}
function fail(msg) {
  console.error(`[ru-installer] ERROR: ${msg}`);
  process.exitCode = 1;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMainChunk(assetsDir) {
  // Since v2.2 the i18n runtime no longer lives in a useAppFontEffects chunk
  // (that file is now only a preload manifest); the runtime sits in the app
  // entry chunk, whose name is not stable. Discover it by content: the only
  // chunk containing the LOCALES array.
  const names = fs.readdirSync(assetsDir).filter((n) => n.endsWith('.js'));
  const byContent = names.filter((n) => {
    try {
      const src = fs.readFileSync(path.join(assetsDir, n), 'utf8');
      // v2.12+ minifies with backtick string literals; older builds use double quotes.
      return /\[["'`]en["'`]/.test(src);
    } catch {
      return false;
    }
  });
  if (byContent.length === 1) return path.join(assetsDir, byContent[0]);
  if (byContent.length > 1) {
    // PWA installs ship a second chunk carrying the same LOCALES array — pick the
    // one that also holds the dictionary loader, or we patch a file the app never loads.
    const withLoader = byContent.filter((n) =>
      fs.readFileSync(path.join(assetsDir, n), 'utf8').includes('{dict:'));
    if (withLoader.length === 1) return path.join(assetsDir, withLoader[0]);
    throw new Error(`multiple locale-array chunks, dictionary loader ambiguous (${byContent.join(', ')})`);
  }
  const legacy = names.filter((n) => /^useAppFontEffects-[^/]+\.js$/.test(n));
  if (byContent.length === 0 && legacy.length === 1) return path.join(assetsDir, legacy[0]);
  throw new Error(`expected exactly one i18n runtime chunk, found ${byContent.length} by content (${legacy.length} legacy)`);
}

function backup(file) {
  const bak = `${file}.bak`;
  if (!fs.existsSync(bak)) {
    fs.copyFileSync(file, bak);
    log(`backup created: ${path.basename(bak)}`);
  }
}

function restore(file) {
  const bak = `${file}.bak`;
  if (!fs.existsSync(bak)) return false;
  fs.copyFileSync(bak, file);
  fs.rmSync(bak);
  log(`restored: ${path.basename(file)}`);
  return true;
}

function patchRuntime(runtimePath, ruChunkName) {
  const name = path.basename(runtimePath);
  let src = fs.readFileSync(runtimePath, 'utf8');

  // 1. LOCALES array: add 'ru' (generic — the only array starting with ["en" / [`en`] that holds locales).
  if (!/["'`]ru["'`]\]/.test(src)) {
    const m = src.match(/\[(["'`])en\1[^\]]*\]/);
    if (!m) throw new Error(`${name}: LOCALES array not found`);
    const q = m[1];
    src = src.replace(m[0], `${m[0].slice(0, -1)},${q}ru${q}]`);
    log(`${name}: patched LOCALES`);
  } else {
    log(`${name}: LOCALES already patched`);
  }

  // 2. LOCALE_LABEL_KEYS: add ru -> common.language.russian (generic: last entry before } of the nL object).
  if (!/ru:["'`]common\.language\.russian["'`]/.test(src)) {
    // Find the nL object by its unique content (en -> common.language.english).
    const nLRe = /\{en:(["'`])common\.language\.english\1[^}]*?\}/;
    const m = src.match(nLRe);
    if (!m) throw new Error(`${name}: LOCALE_LABEL_KEYS (nL) marker not found`);
    const q = m[1];
    src = src.replace(nLRe, (all) => `${all.slice(0, -1)},ru:${q}${RUSSIAN_LABEL_KEY}${q}}`);
    log(`${name}: patched LOCALE_LABEL_KEYS`);
  } else {
    log(`${name}: LOCALE_LABEL_KEYS already patched`);
  }

  // 3. normalizeLocale: add the ru / ru-* branch as the last check before the default.
  if (!/startsWith\((["'`])ru-\1\)/.test(src)) {
    const ident = '[A-Za-z_$][\\w$]*';
    const quoteOrIdent = `${ident}|["'\`][^"'\`]*["'\`]`;
    // v2.7.3 split the locale chain out of normalizeLocale: the chain became a
    // helper and normalizeLocale is now `return chain(value) ?? DEFAULT`. Map
    // ru in the wrapper so the fix does not depend on the chain's internals.
    const wrapperRe = new RegExp(`function (${ident})\\((${ident})\\)\\{return (${ident})\\(\\2\\)\\?\\?(${quoteOrIdent})\\}`);
    const wm = src.match(wrapperRe);
    if (wm) {
      const chainStart = src.indexOf(`function ${wm[3]}(`);
      const chainHead = chainStart >= 0 ? src.slice(chainStart, chainStart + 6000) : '';
      if (chainStart < 0 || !/startsWith\((["'`])pl-\1\)/.test(chainHead)) {
        throw new Error(`${name}: normalizeLocale wrapper does not reference the locale chain`);
      }
      src = src.replace(
        wm[0],
        `function ${wm[1]}(${wm[2]}){const n=${wm[2]}?String(${wm[2]}).toLowerCase().replace(/_/g,"-"):"";` +
        `if(n==="ru"||n.startsWith("ru-"))return"ru";return ${wm[3]}(${wm[2]})??${wm[4]}}`,
      );
      if (!/startsWith\((["'`])ru-\1\)/.test(src)) throw new Error(`${name}: normalizeLocale marker not found after attempted fix`);
      log(`${name}: patched normalizeLocale (wrapper form)`);
    } else {
      const funcRe = new RegExp(`function\\s+(${ident})\\s*\\((${ident})\\)[^{]*\\{[^}]*startsWith\\(["'\`]pl-["'\`]\\)`, 's');
      const funcM = src.match(funcRe);
      if (!funcM) throw new Error(`${name}: normalizeLocale function not found`);
      const arg = funcM[2];
      const sLIdx = src.indexOf(`function ${funcM[1]}(`);
      const afterSL = src.slice(sLIdx);
      const fbM = afterSL.match(/([$\w]+)\}function\s+[$\w]+\s*\(/);
      if (!fbM) throw new Error(`${name}: normalizeLocale fallback not found`);
      const fallbackVar = fbM[1].match(/([$\w]+)$/) ? fbM[1].match(/([$\w]+)$/)[1] : fbM[1];
      const needle = `${fallbackVar}}function`;
      src = src.replace(needle, `${arg}==="ru"||${arg}.startsWith("ru-")?"ru":${fallbackVar}}function`);
      if (!/startsWith\((["'`])ru-\1\)/.test(src)) throw new Error(`${name}: normalizeLocale marker not found after attempted fix`);
      log(`${name}: patched normalizeLocale`);
    }
  } else {
    log(`${name}: normalizeLocale already patched`);
  }

  // 4. Dictionary loader chain: add the ru dynamic import as the last locale before the enDict fallback.
  const fallbackRe = /:\{dict:[\w$]+\}/;
  const fb = src.match(fallbackRe);
  const ruLoaderRe = /===(["'`])ru\1\?await/;
  if (!fb && !ruLoaderRe.test(src)) throw new Error(`${name}: dictionary loader fallback not found`);
  if (!ruLoaderRe.test(src)) {
    const beforeFallback = src.slice(0, src.indexOf(fb[0]));
    const lastBranchRe =
      /(\w+)===(["'`])[^"'`]+\2\?await (\w+)\(\(\)=>import\("\.\/[^"]+"\),(?:__vite__mapDeps\(\[[0-9,]*\]\)|\[\])\):[^:]*$/;
    const tail = beforeFallback.slice(-800);
    const lm = tail.match(lastBranchRe) ?? beforeFallback.match(lastBranchRe);
    if (!lm) throw new Error(`${name}: dictionary loader last branch not found`);
    const lVar = lm[1];
    const wrap = lm[3];
    // .catch keeps startup alive if the chunk is gone (app auto-update wiped assets
    // while leaving the patched chunk behind; an unhandled import rejection used to
    // strand the UI on the loading screen forever).
    const ruBranch = `:${lVar}==="ru"?await ${wrap}(()=>import("./${ruChunkName}"),[]).catch(()=>(${fb[0].slice(1)})):${fb[0].slice(1)}`;
    src = src.replace(fallbackRe, ruBranch);
    log(`${name}: patched dictionary loader`);
  } else if (!src.includes('.catch(()=>({dict:') && fb) {
    // Upgrade a previously patched loader (no import fallback) to the catching form.
    const plain = `(()=>import("./${ruChunkName}"),[]):`;
    if (src.includes(plain)) {
      src = src.replace(plain, `(()=>import("./${ruChunkName}"),[]).catch(()=>(${fb[0].slice(1)})):`);
      log(`${name}: added import fallback to ru loader`);
    }
  } else {
    log(`${name}: dictionary loader already patched`);
  }

  fs.writeFileSync(runtimePath, src);
}

// The app maps a UI locale to a lazy joke-file loader. A locale the fork adds
// but upstream never ships (ru) has no loader, and since v2.7.0 the module asks
// for one on every locale change: LOADERS[locale]() throws inside the store
// subscription and the app never leaves the splash screen. An optional call
// keeps the callers' ordinary translated text for an unknown locale.
const EASTER_LOADER_BROKEN = /([A-Za-z_$][\w$]*)\[([A-Za-z_$][\w$]*)\]\(\)\.then\(\(\{copy:/;
const EASTER_LOADER_PATCHED = /([A-Za-z_$][\w$]*)\[([A-Za-z_$][\w$]*)\](\?\.\(\))\.then\(\(\{copy:/;
const EASTER_LOADER_GUARDED = /([A-Za-z_$][\w$]*)\[([A-Za-z_$][\w$]*)\];([A-Za-z_$][\w$]*)&&\([A-Za-z_$][\w$]*\.add\(\2\),\3\(\)\.then\(\(\{copy:/;

function patchEasterEggLoaders(assetsDir) {
  let patched = 0;
  let guarded = 0;
  for (const name of fs.readdirSync(assetsDir).filter((n) => n.endsWith('.js'))) {
    const file = path.join(assetsDir, name);
    const src = fs.readFileSync(file, 'utf8');
    if (!src.includes('.then(({copy:')) continue;
    if (EASTER_LOADER_PATCHED.test(src) || EASTER_LOADER_GUARDED.test(src)) {
      guarded += 1;
      continue;
    }
    if (!EASTER_LOADER_BROKEN.test(src)) {
      throw new Error(`${name}: easter-egg loader shape not recognized`);
    }
    const next = src.replace(EASTER_LOADER_BROKEN, '$1[$2]?.().then(({copy:');
    backup(file);
    fs.writeFileSync(file, next);
    log(`${name}: patched easter-egg loader fallback`);
    patched += 1;
  }
  if (patched === 0 && guarded === 0) throw new Error('easter-egg loader not found');
  if (guarded > 0 && patched === 0) log('easter-egg loader: already guarded');
}

function patchLocales(assetsDir) {
  const localeRe = /^(en|de|es|fr|it|gl|ja|ko|nl|pl|pt-BR|tr|uk|ar|he|zh-CN|zh-TW)-[^/]+\.js$/;
  const names = fs.readdirSync(assetsDir).filter((n) => localeRe.test(n));
  for (const name of names) {
    const locale = name.replace(/^([a-z]{2}(-[A-Z]{2})?)-.*\.js$/, '$1');
    const file = path.join(assetsDir, name);
    let src = fs.readFileSync(file, 'utf8');
    if (src.includes(RUSSIAN_LABEL_KEY)) {
      log(`${name}: already patched`);
      continue;
    }
    // v2.12+ puts dictionary values in backtick literals; older builds use double quotes.
    const re = /"common\.language\.japanese":\s*(["'`])((?:[^"'`\\]|\\.)*)\1/;
    if (!re.test(src)) {
      log(`${name}: no common.language.japanese marker, skipping`);
      continue;
    }
    const val = RUSSIAN_PER_LOCALE[locale] ?? 'Russian';
    const next = src.replace(re, (all, q) => `${all},"${RUSSIAN_LABEL_KEY}":${q}${val}${q}`);
    backup(file);
    fs.writeFileSync(file, next);
    log(`patched locale: ${name} (russian: ${val})`);
  }
}

function copyRuChunk(assetsDir) {
  const srcFile = path.join(__dirname, RUSSIAN_NAME);
  if (!fs.existsSync(srcFile)) {
    throw new Error(`bundled ${RUSSIAN_NAME} is missing next to the patcher`);
  }
  const destFile = path.join(assetsDir, RUSSIAN_NAME);
  if (fs.existsSync(destFile)) {
    log(`${RUSSIAN_NAME}: already present`);
    return;
  }
  fs.copyFileSync(srcFile, destFile);
  log(`copied: ${RUSSIAN_NAME}`);
}

function cmdInstall(assetsDir) {
  copyRuChunk(assetsDir);
  const runtime = findMainChunk(assetsDir);
  backup(runtime);
  patchRuntime(runtime, RUSSIAN_NAME);
  patchLocales(assetsDir);
  patchEasterEggLoaders(assetsDir);
  log('DONE — restart OpenChamber, then Settings -> Appearance -> Language -> Russian.');
}

function cmdUninstall(assetsDir) {
  const backups = fs.readdirSync(assetsDir).filter((n) => n.endsWith('.js.bak'));
  for (const name of backups) {
    restore(path.join(assetsDir, name.slice(0, -'.bak'.length)));
  }
  const ruChunk = path.join(assetsDir, RUSSIAN_NAME);
  if (fs.existsSync(ruChunk)) {
    fs.rmSync(ruChunk);
    log(`removed: ${RUSSIAN_NAME}`);
  }
  log('DONE — original files restored.');
}

const [, , cmd, assetsArg] = process.argv;
if (!assetsArg) {
  console.error('usage: node openchamber-ru-patch.mjs <install|uninstall> <assetsDir>');
  process.exit(2);
}
const assetsDir = path.resolve(assetsArg);
if (!fs.existsSync(assetsDir) || !fs.statSync(assetsDir).isDirectory()) {
  console.error(`[ru-installer] ERROR: not a directory: ${assetsDir}`);
  process.exit(2);
}
try {
  if (cmd === 'install') cmdInstall(assetsDir);
  else if (cmd === 'uninstall') cmdUninstall(assetsDir);
  else throw new Error(`unknown command: ${cmd}`);
} catch (err) {
  fail(err.message);
}
