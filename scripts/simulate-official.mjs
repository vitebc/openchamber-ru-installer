#!/usr/bin/env node
// Simulate an official (non-ru) web UI build for the CI smoke test.
//
// Given an assets dir that was built WITH the Russian locale bundled, this
// script strips every ru marker so the result looks like a fresh upstream
// release. It is the exact mirror of what patch/openchamber-ru-patch.mjs adds,
// using regexes that tolerate different minified variable names.
//
// Usage: node scripts/simulate-official.mjs <assets-with-ru> [outDir]
// Output: <outDir>/assets  (default: scripts/.simulate-official/assets)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const [srcArg, outArg] = process.argv.slice(2);
if (!srcArg) {
  console.error('usage: node scripts/simulate-official.mjs <assets-with-ru> [outDir]');
  process.exit(2);
}
const SRC = path.resolve(srcArg);
const OUT = path.resolve(outArg ?? path.join(ROOT, 'scripts', '.simulate-official'));
const DST = path.join(OUT, 'assets');

if (!fs.existsSync(SRC) || !fs.statSync(SRC).isDirectory()) {
  console.error(`not a directory: ${SRC}`);
  process.exit(2);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(DST, { recursive: true });
for (const f of fs.readdirSync(SRC)) {
  fs.copyFileSync(path.join(SRC, f), path.join(DST, f));
}

function fail(msg) {
  console.error(`[simulate] ERROR: ${msg}`);
  process.exit(1);
}

function stripAll(name, src, frag) {
  if (!src.includes(frag)) {
    fail(`${name}: strip fragment not found: ${frag.slice(0, 70)}`);
  }
  return src.split(frag).join('');
}

// 1. Remove bundled ru dictionary chunks.
for (const f of fs.readdirSync(DST)) {
  if (/^ru-[^/]+\.js$/.test(f)) fs.rmSync(path.join(DST, f));
}

// 2. Strip ru from the i18n runtime chunk (discovered by content: since v2.2
// the useAppFontEffects chunk is only a preload manifest).
const mainCandidates = fs.readdirSync(DST).filter((f) => {
  if (!f.endsWith('.js')) return false;
  try {
    const src = fs.readFileSync(path.join(DST, f), 'utf8');
    return /\[["'`]en["'`]/.test(src);
  } catch {
    return false;
  }
});
let main = mainCandidates;
if (main.length > 1) {
  // Other chunks may carry an unrelated `en` array (e.g. an Intl list or the
  // easter-egg locale set); the dictionary runtime is the one with `{dict:`.
  const withLoader = mainCandidates.filter((f) =>
    fs.readFileSync(path.join(DST, f), 'utf8').includes('{dict:'));
  if (withLoader.length === 1) main = withLoader;
}
if (main.length !== 1) fail(`expected one i18n runtime chunk, found ${main.length}`);
const mainPath = path.join(DST, main[0]);
let src = fs.readFileSync(mainPath, 'utf8');

// LOCALES tail: '…,"pl","ja","ru"]' -> '…,"pl","ja"]' (keep the closing bracket).
// v2.12+ puts string literals in backticks: '…,`pl`,`ja`,`ru`]'.
if (!/,(["'`])ru\1\]/.test(src)) fail('LOCALES strip regex not found');
src = src.replace(/,(["'`])ru\1\]/, ']');

// LOCALE_LABEL_KEYS entry: ',ru:"common.language.russian"}' -> '}'
const labelRe = /,ru:(["'`])common\.language\.russian\1\}/;
if (!labelRe.test(src)) fail('LOCALE_LABEL_KEYS strip regex not found');
src = src.replace(labelRe, '}');

// normalizeLocale branch: old builds carry the ternary
// '<var>==="ru"||<var>.startsWith("ru-")?"ru":'; v2.7.3 builds carry the if
// statement '<var>==="ru"||<var>.startsWith("ru-"))return"ru";' inside the
// chain helper. Strip whichever form the fork build produced (quotes may be
// double quotes or v2.12+ backticks).
const normTernary = /(\w+)===(["'`])ru\2\|\|\1\.startsWith\(\2ru-\2\)\?\2ru\2:/;
const normIf = /if\((\w+)===(["'`])ru\2\|\|\1\.startsWith\(\2ru-\2\)\)return\2ru\2;?/;
if (normTernary.test(src)) {
  src = src.replace(normTernary, '');
} else if (normIf.test(src)) {
  src = src.replace(normIf, '');
} else {
  fail('normalizeLocale strip regex not found');
}

// Dictionary loader branch: '<var>==="ru"?await <fn>(()=>import("./ru-*.js"),[]):' removed
// (v2 shares vendor deps via __vite__mapDeps([...]); 1.x used empty [].)
const loaderRe = /(\w+)===(["'`])ru\2\?await (\w+)\(\(\)=>import\("\.\/ru-[^"]+"\),(?:__vite__mapDeps\(\[[0-9,]*\]\)|\[\])\):/;
if (!loaderRe.test(src)) fail('dictionary loader strip regex not found');
src = src.replace(loaderRe, '');

fs.writeFileSync(mainPath, src);

// 3. Strip common.language.russian from every locale dictionary chunk.
const localeRe = /^(en|de|es|fr|it|gl|ja|ko|nl|pl|pt-BR|tr|uk|ar|he|zh-CN|zh-TW)-[^/]+\.js$/;
let strippedLocales = 0;
for (const f of fs.readdirSync(DST)) {
  if (!localeRe.test(f)) continue;
  const p = path.join(DST, f);
  let c = fs.readFileSync(p, 'utf8');
  if (c.includes('common.language.russian')) {
    // Value may be double-quoted or (v2.12+) a backtick literal.
    const re = /,"common\.language\.russian":\s*(["'`])(?:[^"'`\\]|\\.)*\1/g;
    if (!re.test(c)) fail(`${f}: cannot strip common.language.russian`);
    c = c.replace(re, '');
    fs.writeFileSync(p, c);
    strippedLocales += 1;
  }
}

console.log(
  `[simulate] official-like build written to ${DST} ` +
    `(main: ${main[0]}, locales stripped: ${strippedLocales})`,
);
