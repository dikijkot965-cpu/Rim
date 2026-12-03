#!/usr/bin/env node
/**
 * Parse executable inline classic scripts in index.html without executing them.
 * External scripts and non-JavaScript data blocks are intentionally excluded.
 * This catches syntax failures that node --check cannot see inside HTML.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(root, 'index.html');
if (!fs.existsSync(htmlPath)) {
  console.error('[inline-script-check] ERROR: index.html is missing.');
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');
const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const failures = [];
let checked = 0;
let skippedModules = 0;

for (const match of html.matchAll(scriptPattern)) {
  const attributes = match[1] || '';
  const source = match[2] || '';
  if (/\bsrc\s*=/.test(attributes) || !source.trim()) continue;

  const type = attributes.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1]?.trim().toLowerCase() || '';
  if (type === 'module') {
    skippedModules += 1;
    continue;
  }
  if (type && !['text/javascript', 'application/javascript'].includes(type)) continue;

  const contentOffset = match.index + match[0].indexOf('>') + 1;
  const lineOffset = html.slice(0, contentOffset).split('\n').length - 1;
  checked += 1;
  try {
    new vm.Script(source, { filename: 'index.html', lineOffset });
  } catch (error) {
    failures.push(`index.html inline script #${checked}: ${error.message}`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`[inline-script-check] ERROR: ${failure}`);
  process.exit(1);
}

console.log(`[inline-script-check] Passed: ${checked} classic inline scripts parsed; ${skippedModules} inline module scripts skipped.`);
