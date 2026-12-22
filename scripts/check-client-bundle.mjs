#!/usr/bin/env node
/**
 * Fails if assessed hidden information reaches the client bundle.
 * Run after `next build`: node scripts/check-client-bundle.mjs
 *
 * Markers are strings that exist only in the capstone engine or in capstone
 * scenario data (rumour findings, uncertainty parameters, stream keys).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MARKERS = ['capstone:project', 'capstone:intel', 'costUncertainty', 'durationUncertainty', 'service and returns centre', 'neighbouring plant', 'asked about display space', 'capstone-preview-', 'preview:project:'];
const root = '.next/static';
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|json|map|html|txt)$/.test(f)) files.push(p);
  }
};
try {
  walk(root);
} catch {
  console.error(`No ${root}: run next build first.`);
  process.exit(2);
}
const hits = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of MARKERS) if (text.includes(m)) hits.push(`${f}: ${m}`);
}
if (hits.length) {
  console.error('Hidden capstone information found in client bundle:\n' + hits.join('\n'));
  process.exit(1);
}
console.log(`Client bundle clean: ${files.length} files, ${MARKERS.length} markers checked.`);
