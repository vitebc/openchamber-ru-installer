#!/usr/bin/env node
// CI smoke-test: verify that an assets dir patched by openchamber-ru-patch.mjs
// contains a complete, syntactically valid Russian locale wiring.
//
// Usage: node scripts/verify-patched.mjs <assetsDir>

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const [dirArg] = process.argv.slice(2);
if (!dirArg) {
  console.error('usage: node scripts/verify-patched.mjs <assetsDir>');
  process.exit(2);
}
const dir = path.resolve(dirArg);
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
  console.error(`not a directory: ${dir}`);
  process.exit(2);
}

function fail(msg) {
  console.error(`[verify] ERROR: ${msg}`);
  process.exit(1);
}
function checkSyntax(file) {
  const tmp = path.join(tmpdir(), `oc-check-${process.pid}-${path.basename(file)}.mjs`);
  fs.copyFileSync(file, tmp);
  try {
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
  } catch (err) {
    fail(`${path.basename(file)}: syntax check failed:\n${String(err.stderr || err).slice(0, 500)}`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

const mainCandidates = fs.readdirSync(dir).filter((f) => {
  if (!f.endsWith('.js')) return false;
  try {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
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
    fs.readFileSync(path.join(dir, f), 'utf8').includes('{dict:'));
  if (withLoader.length === 1) main = withLoader;
}
if (main.length !== 1) fail(`expected one i18n runtime chunk, found ${main.length}`);
const mainSrc = fs.readFileSync(path.join(dir, main[0]), 'utf8');
checkSyntax(path.join(dir, main[0]));

const checks = [
  ['LOCALES contains ru', /["'`]ru["'`]\]/.test(mainSrc)],
  ['LOCALE_LABEL_KEYS has ru', /ru:["'`]common\.language\.russian["'`]/.test(mainSrc)],
  ['normalizeLocale has ru branch', /startsWith\(["'`]ru-["'`]\)\?["'`]ru["'`]|startsWith\(["'`]ru-["'`]\)\)+return["'`]ru["'`]/.test(mainSrc)],
  ['loader imports ru chunk', /import\(["'`]\.\/ru-ruinstaller\.js["'`]\)/.test(mainSrc)],
];
for (const [name, ok] of checks) {
  if (!ok) fail(`runtime chunk missing: ${name}`);
  console.log(`[verify] ok: ${name}`);
}

const ruChunk = path.join(dir, 'ru-ruinstaller.js');
if (!fs.existsSync(ruChunk)) fail('ru-ruinstaller.js not present');
checkSyntax(ruChunk);
const ruSrc = fs.readFileSync(ruChunk, 'utf8');
if (!ruSrc.includes('common.language.russian":"Русский')) {
  fail('ru-ruinstaller.js missing common.language.russian label');
}
console.log(`[verify] ok: ru-ruinstaller.js (${ruSrc.length} chars)`);

// Upstream v2.7.0 asks the easter-egg copy module for a loader on every locale
// change; the ru fork has no copy file, so an unguarded call crashes startup.
let easterChecked = 0;
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.js')) continue;
  const file = path.join(dir, f);
  const c = fs.readFileSync(file, 'utf8');
  if (!c.includes('.then(({copy:')) continue;
  if (/([A-Za-z_$][\w$]*)\[([A-Za-z_$][\w$]*)\]\(\)\.then\(\(\{copy:/.test(c)) {
    fail(`${f}: easter-egg loader is unguarded (ru locale would crash startup)`);
  }
  checkSyntax(file);
  easterChecked += 1;
}
if (easterChecked === 0) fail('easter-egg loader not found');
console.log(`[verify] ok: easter-egg loader guarded in ${easterChecked} chunk(s)`);

const localeRe = /^(en|de|es|fr|it|gl|ja|ko|nl|pl|pt-BR|tr|uk|ar|he|zh-CN|zh-TW)-[^/]+\.js$/;
let locales = 0;
let skipped = 0;
for (const f of fs.readdirSync(dir)) {
  if (!localeRe.test(f)) continue;
  const c = fs.readFileSync(path.join(dir, f), 'utf8');
  // Since v2.0.3 Vite also emits regional chunks (de-DE-*.js, …) that match
  // the locale prefix but carry Intl data, not dictionaries. Only dictionary
  // chunks (with the language-label marker) must carry the russian label.
  if (!c.includes('"common.language.japanese"')) {
    skipped += 1;
    continue;
  }
  if (!c.includes('"common.language.russian"')) {
    fail(`${f}: missing common.language.russian`);
  }
  locales += 1;
}
if (locales === 0) fail('no locale chunks found to verify');
console.log(`[verify] ok: common.language.russian present in ${locales} locale chunks (skipped ${skipped} non-dictionary chunks)`);
console.log('[verify] PASS');
