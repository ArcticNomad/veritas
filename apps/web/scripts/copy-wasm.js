// Self-host the MediaPipe WASM runtime so proctoring works without a CDN.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let src;
try {
  // the package doesn't export ./package.json, so resolve its entry file and walk up to the package root
  let dir = path.dirname(require.resolve('@mediapipe/tasks-vision'));
  while (!fs.existsSync(path.join(dir, 'wasm')) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  src = path.join(dir, 'wasm');
  if (!fs.existsSync(src)) throw new Error('wasm folder not found');
} catch {
  console.warn('@mediapipe/tasks-vision not installed yet; skipping wasm copy');
  process.exit(0);
}
const dst = path.resolve(here, '../public/mediapipe/wasm');
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log('MediaPipe wasm copied to apps/web/public/mediapipe/wasm');
