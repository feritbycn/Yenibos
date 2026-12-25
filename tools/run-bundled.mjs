// Oyun kodunu (JSON ve worker içe aktarımlarıyla) Node'da çalıştırmak için testi esbuild ile paketleyip koşar.
import { build } from 'esbuild'; import { spawnSync } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const dir = mkdtempSync('node_modules/.t-'), out = join(dir, 't.mjs');
await build({ entryPoints: [process.argv[2]], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
const r = spawnSync(process.execPath, [out], { stdio: 'inherit' }); rmSync(dir, { recursive: true }); process.exit(r.status ?? 1);
