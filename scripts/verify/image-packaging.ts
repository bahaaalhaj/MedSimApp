import { createRequire } from 'node:module';
import { readFileSync, statSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const { glob } = require('@vercel/build-utils');
const root = resolve(import.meta.dirname, '../..');
const config = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8')).functions['api/index.py'];
const released = JSON.parse(readFileSync(resolve(root, 'docs/generated/image-release-manifest.server.json'), 'utf8'));
// Reproduce a clean deployment checkout. Local ignored model caches and WSL
// package symlinks are not uploaded by Git and must not enter this inventory.
const parent = resolve(tmpdir());
const checkout = mkdtempSync(resolve(parent, 'medsim-image-package-'));
let files: Record<string, unknown>;
try {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const path of tracked) {
    mkdirSync(dirname(resolve(checkout, path)), { recursive: true });
    copyFileSync(resolve(root, path), resolve(checkout, path));
  }
  files = await glob('**', { cwd: checkout, ignore: [config.excludeFiles] });
  Object.assign(files, await glob(config.includeFiles, checkout));
} finally {
  if (dirname(checkout) !== parent || !checkout.startsWith(resolve(parent, 'medsim-image-package-'))) throw new Error('Invalid package staging directory');
  rmSync(checkout, { recursive: true, force: true });
}
const paths = Object.keys(files);
const expectedImages = new Set<string>(released.mappings.map((row: { file: string }) => `docs/generated/private-images/${row.file}`));
const actualImages = paths.filter((path) => !path.endsWith('.py') && !/^docs\/generated\/(curation-manifest|investigation-manifest\.server|local-ai-manifest\.server|image-release-manifest\.server)\.json$/.test(path));
if (actualImages.some((path) => !expectedImages.has(path)) || [...expectedImages].some((path) => !paths.includes(path))) throw new Error('Actual function packaging includes unexpected files or omits a released image');
for (const path of expectedImages) {
  const data = readFileSync(resolve(root, path));
  const sha = createHash('sha256').update(data).digest('hex');
  if (path !== `docs/generated/private-images/${sha}.png`) throw new Error('Packaged private image hash mismatch');
  if (4 * Math.ceil(data.length / 3) > 4_000_000) throw new Error('Packaged image exceeds conservative binary/base64 response-size gate');
}
const largestImage = Math.max(0, ...[...expectedImages].map((path) => statSync(resolve(root, path)).size));
const bytes = paths.reduce((sum, path) => sum + statSync(resolve(root, path)).size, 0);
// Conservative project gate below Vercel's documented 500 MB Python function limit.
// Actual Preview builder also measures installed Python dependencies and platform files.
if (bytes > 200 * 1024 * 1024) throw new Error('Protected function source payload exceeds the project 200 MiB gate; prepare a private alternative before release');
console.log(`PASS  actual Vercel source packaging: ${paths.length} files, ${bytes} bytes, ${expectedImages.size} released images; no authoring originals/workbook or unrelated runtime files`);
console.log(`PASS  protected response sizes: largest PNG ${largestImage} bytes; base64 ${4 * Math.ceil(largestImage / 3)} bytes (below 4,000,000-byte project gate)`);
