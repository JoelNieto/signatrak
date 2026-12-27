/**
 * FR-04-052, XR-10: what a signer downloads to open /firmar, read from the production build.
 * Fails when it holds sender code or outgrows the budget. A size is checked and not a time:
 * times on shared CI machines vary too much to trust.
 *
 *   node tools/check-signing-bundle.mjs dist/apps/web
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** 149 KB opened in 1.7 s on a slow 4G link (1.6 Mbps, 150 ms, 4x slower CPU) on 2026-12-26; 205 KB took 2 s. */
const BUDGET_KB = 175;
const ENTRIES = ['apps/web/src/main.ts', 'libs/web/feature-signing/src/index.ts'];
const SENDER_CODE = [
  /(^|\/)libs\/web\/data-access\//,
  /(^|\/)libs\/web\/feature-(?!signing\/)/,
  /\/node_modules\/(@tanstack\/|graphql\/|graphql-ws\/|graphql-request\/)/,
];

const dist = process.argv[2] ?? 'dist/apps/web';
const { outputs } = JSON.parse(readFileSync(join(dist, 'browser-stats.json'), 'utf8'));

/** The entries and everything they import statically; lazy chunks load later, or never. */
const loaded = new Set();
function load(file) {
  if (loaded.has(file)) return;
  loaded.add(file);
  for (const i of outputs[file].imports) {
    if (i.kind === 'import-statement' && !i.external) load(i.path);
  }
}
for (const entry of ENTRIES) {
  const file = Object.keys(outputs).find((name) => outputs[name].entryPoint === entry);
  if (!file) throw new Error(`${entry} is not an entry point of the build in ${dist}`);
  load(file);
}

const senderFiles = [...loaded].flatMap((file) =>
  Object.entries(outputs[file].inputs)
    .filter(
      ([path, { bytesInOutput }]) => bytesInOutput > 0 && SENDER_CODE.some((r) => r.test(path)),
    )
    .map(([path]) => path),
);

const browser = join(dist, 'browser');
const styles = readdirSync(browser).filter((name) => /^styles-.*\.css$/.test(name));
const bytes = ['index.html', ...styles, ...loaded].reduce(
  (sum, name) => sum + gzipSync(readFileSync(join(browser, name))).length,
  0,
);
const kb = Math.round(bytes / 1024);

console.log(`Signing page: ${kb} KB gzipped of ${BUDGET_KB} KB, ${loaded.size} scripts`);
if (senderFiles.length > 0) {
  console.error(`FR-04-052: signers would download sender code:\n  ${senderFiles.join('\n  ')}`);
  process.exitCode = 1;
}
if (kb > BUDGET_KB) {
  console.error(`XR-10: over the ${BUDGET_KB} KB budget`);
  process.exitCode = 1;
}
