/**
 * OCR for scanned / photographed exam papers (PDFs with no text layer).
 *
 * - pdfjs renders each page to a bitmap with @napi-rs/canvas (already a pdfjs dependency).
 * - Tesseract (pre-trained LSTM OCR, English model bundled via @tesseract.js-data/eng — no downloads at runtime)
 *   turns the bitmap into text lines.
 * - One worker is shared and shut down after a minute idle so it never keeps the process alive.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { createWorker } from 'tesseract.js';

const require = createRequire(import.meta.url);
const LANG_PATH = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');

export const OCR_MAX_PAGES = 8;
const TARGET_WIDTH = 2000; // px — enough for ~10pt print without making OCR slow

let workerP = null;
let idleTimer = null;
let queue = Promise.resolve();

function getWorker() {
  workerP ??= createWorker('eng', 1, { langPath: LANG_PATH, gzip: true, cacheMethod: 'none' }).catch((e) => {
    workerP = null;
    throw e;
  });
  return workerP;
}

function scheduleIdleShutdown() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const p = workerP;
    workerP = null;
    try { await (await p)?.terminate(); } catch { /* ignore */ }
  }, 60000);
  idleTimer.unref?.();
}

/** Render one pdfjs page to a PNG buffer. */
async function renderPage(doc, page) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.max(1, Math.min(4, TARGET_WIDTH / base.width));
  const viewport = page.getViewport({ scale });
  const { canvas, context } = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport, canvas }).promise;
  return canvas.toBuffer('image/png');
}

/** Characters OCR produces from table borders, stray marks and checkbox grids. */
const JUNK_TOKEN = /^[|[\]{}()\d/\.,:;'"`~_\-—=+*§¢£€°!]+$/;

function isJunk(word) {
  const t = word.text;
  if (word.confidence < 45) return true; // e.g. table cells read as "t1fala]s]" (conf ≈ 0)
  if (/[|{}]/.test(t) && (t.match(/[A-Za-z]/g) || []).length <= 2) return true;
  return JUNK_TOKEN.test(t) && /[|[\]{}]/.test(t);
}

/**
 * Build a clean line from Tesseract words: drop trailing noise (tables/figures beside the text,
 * margin marks). Leading tokens are kept even if low-confidence — sub-part markers like "(a)[2]"
 * score low but matter.
 */
export function cleanWords(words) {
  const ws = [...words];
  while (ws.length > 1 && isJunk(ws[ws.length - 1])) ws.pop();
  return ws.map((w) => w.text).join(' ').replace(/^\|\s*/, '').trim();
}

/**
 * OCR every page (up to OCR_MAX_PAGES) of an already-opened pdfjs document.
 * Returns { lines: [{page, text}], confidence, pagesRead }.
 */
export async function ocrDocument(doc) {
  const run = async () => {
    clearTimeout(idleTimer);
    try {
      const worker = await getWorker();
      const lines = [];
      let confSum = 0;
      const n = Math.min(doc.numPages, OCR_MAX_PAGES);
      for (let p = 1; p <= n; p++) {
        const page = await doc.getPage(p);
        const png = await renderPage(doc, page);
        const { data } = await worker.recognize(png, {}, { blocks: true, text: false });
        confSum += data.confidence || 0;
        for (const block of data.blocks || []) {
          for (const para of block.paragraphs || []) {
            for (const line of para.lines || []) {
              const text = cleanWords(line.words || []);
              if (text.replace(/[^A-Za-z0-9]/g, '').length >= 2) lines.push({ page: p, text });
            }
          }
        }
      }
      return { lines, confidence: n ? Math.round(confSum / n) : 0, pagesRead: n };
    } finally {
      scheduleIdleShutdown();
    }
  };
  // one OCR job at a time — Tesseract is CPU-heavy
  const job = queue.then(run, run);
  queue = job.catch(() => {});
  return job;
}
