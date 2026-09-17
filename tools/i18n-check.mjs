#!/usr/bin/env node
/**
 * tools/i18n-check.mjs — static checks for the LinkVault front-end.
 *
 *   node tools/i18n-check.mjs          (or: npm run check)
 *
 * What it verifies:
 *   1. Every dictionary key exists in BOTH languages (en ↔ ar parity).
 *   2. Every key referenced from markup (data-i18n*) exists in the dictionary.
 *   3. Every key referenced from code (t('…') / tCount('…')) exists.
 *   4. No `{placeholder}` appears in one language but not the other.
 *   5. No inline event handlers (onclick/oninput/…) survive in the markup —
 *      everything must go through UI.delegateActions or addEventListener.
 *   6. Every page loads js/i18n.js before its Bootstrap stylesheet.
 *
 * Exits non-zero on the first failing category, printing every offender.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* ---------------------------------------------------------------- utils */

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (['node_modules', '.git', 'tools'].includes(entry)) continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const htmlFiles = walk(ROOT).filter((f) => f.endsWith('.html'));
const jsFiles = walk(ROOT).filter((f) => f.endsWith('.js'));
const read = (f) => readFileSync(f, 'utf8');

/* --------------------------------------------- 1. load both dictionaries */

const src = read(join(ROOT, 'js/i18n.js'));

function extractDict(lang) {
  const marker = `\n    ${lang}: {`;
  const start = src.indexOf(marker);
  if (start < 0) throw new Error(`could not find dictionary for "${lang}"`);

  // Walk braces from the opening `{` of that language block.
  let i = src.indexOf('{', start + marker.length - 1);
  let depth = 0;
  let end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) { end = j; break; }
    }
  }
  const body = src.slice(i, end + 1);
  const keys = new Map();
  const re = /'([^']+)'\s*:\s*'((?:[^'\\]|\\.)*)'/g;
  let m;
  while ((m = re.exec(body))) keys.set(m[1], m[2]);
  return keys;
}

const EN = extractDict('en');
const AR = extractDict('ar');

const problems = [];
const fail = (category, message) => problems.push(`[${category}] ${message}`);

/* --------------------------------------------- 1. key parity en <-> ar */

/**
 * Plural sets are intentionally asymmetric: English only needs .one/.other,
 * while Arabic legitimately adds .zero/.two/.few/.many (CLDR). Any key that is
 * not a plural form must exist in both languages.
 */
const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const pluralBase = (k) => {
  const i = k.lastIndexOf('.');
  if (i < 0) return null;
  return PLURAL_FORMS.includes(k.slice(i + 1)) ? k.slice(0, i) : null;
};

for (const k of EN.keys()) {
  if (!AR.has(k)) fail('parity', `missing in "ar": ${k}`);
}
for (const k of AR.keys()) {
  if (EN.has(k)) continue;
  const base = pluralBase(k);
  // An Arabic-only plural form is fine as long as English has the base set.
  if (base && EN.has(`${base}.other`)) continue;
  fail('parity', `missing in "en": ${k}`);
}

// Every plural family must at least define .other in both languages.
for (const [dict, name] of [[EN, 'en'], [AR, 'ar']]) {
  const bases = new Set();
  for (const k of dict.keys()) { const b = pluralBase(k); if (b) bases.add(b); }
  for (const b of bases) {
    if (!dict.has(`${b}.other`)) fail('plurals', `"${b}.other" is missing in "${name}"`);
  }
}

/* --------------------------------------------- 4. placeholder parity */

const ph = (s) => (s.match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) || []).sort().join(',');
for (const [k, v] of EN) {
  if (!AR.has(k)) continue;
  const a = ph(v);
  const b = ph(AR.get(k));
  if (a === b) continue;
  // A plural form may legitimately drop {n} ("رابطان" == "two links"),
  // but a key that takes variables in one language must not invent new ones
  // in the other.
  const extra = b.split(',').filter((x) => x && !a.split(',').includes(x));
  if (extra.length || !pluralBase(k)) {
    fail('placeholder', `"${k}" interpolates {${a}} in en but {${b}} in ar`);
  }
}

/* --------------------------------------------- 2. keys used from markup */

const markupAttrs = [
  'data-i18n',
  'data-i18n-html',
  'data-i18n-placeholder',
  'data-i18n-title',
  'data-i18n-aria',
];

for (const f of htmlFiles) {
  const text = read(f);
  for (const attr of markupAttrs) {
    const re = new RegExp(`${attr}="([^"]+)"`, 'g');
    let m;
    while ((m = re.exec(text))) {
      if (!EN.has(m[1])) fail('markup', `${f.replace(ROOT + '/', '')}: ${attr}="${m[1]}" is not defined`);
    }
  }
}

/* --------------------------------------------- 3. keys used from code */

for (const f of jsFiles) {
  if (f.endsWith('i18n.js')) continue; // the dictionary itself
  const text = read(f);
  const rel = f.replace(ROOT + '/', '');

  // Dynamically composed keys, e.g. t('auth.strength.' + passed).
  // Collected first so the static pass does not flag the bare prefix.
  const dynamicPrefixes = [];
  const reDyn = /(?<![A-Za-z0-9_$.])t\(\s*'([^']+)'\s*\+/g;
  let m;
  while ((m = reDyn.exec(text))) {
    const prefix = m[1];
    dynamicPrefixes.push(prefix);
    const variants = [...EN.keys()].filter((k) => k.startsWith(prefix));
    if (!variants.length) fail('code', `${rel}: t('${prefix}' + …) matches no dictionary key`);
  }

  // Static keys. The negative look-behind keeps `tCount('…')` from also
  // matching as `t('…')`.
  const re = /(?<![A-Za-z0-9_$.])t\(\s*'([^']+)'/g;
  while ((m = re.exec(text))) {
    if (dynamicPrefixes.includes(m[1])) continue;
    if (!EN.has(m[1])) fail('code', `${rel}: t('${m[1]}') is not defined`);
  }

  // tCount('<base>', n) needs at least the ".other" form to exist.
  const reCount = /(?<![A-Za-z0-9_$.])tCount\(\s*'([^']+)'/g;
  while ((m = reCount.exec(text))) {
    if (!EN.has(`${m[1]}.other`)) fail('code', `${rel}: tCount('${m[1]}') has no "${m[1]}.other" form`);
  }
}

/* --------------------------------------------- 5. no inline handlers */

const inlineRe = /\son(?:click|input|change|submit|keydown|keyup|focus|blur|load|error|mouseover|mouseout)\s*=\s*"/gi;
for (const f of htmlFiles) {
  const text = read(f);
  let m;
  while ((m = inlineRe.exec(text))) {
    const line = text.slice(0, m.index).split('\n').length;
    fail('inline-handler', `${f.replace(ROOT + '/', '')}:${line} uses ${m[0].trim()}`);
  }
}

/* --------------------------------------------- 6. i18n before Bootstrap */

for (const f of htmlFiles) {
  const text = read(f);
  if (!text.includes('bootstrap')) continue;
  const i18nAt = text.indexOf('js/i18n.js');
  const bsAt = text.search(/<link[^>]+bootstrap[^>]*\.css/i);
  if (i18nAt < 0) { fail('order', `${f.replace(ROOT + '/', '')} never loads js/i18n.js`); continue; }
  if (bsAt >= 0 && bsAt < i18nAt) {
    fail('order', `${f.replace(ROOT + '/', '')}: Bootstrap CSS is linked before js/i18n.js (RTL build cannot be selected)`);
  }
}

/* ---------------------------------------------------------------- report */

const counts = { en: EN.size, ar: AR.size };
console.log(`dictionaries: en=${counts.en} keys, ar=${counts.ar} keys`);
console.log(`scanned: ${htmlFiles.length} html, ${jsFiles.length} js`);

if (problems.length) {
  console.error(`\n✖ ${problems.length} problem(s):`);
  for (const p of problems) console.error('  • ' + p);
  process.exit(1);
}
console.log('\n✓ all i18n / markup checks passed');
