import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from './http.js';

for (const d of ['pdfs', 'scans', 'snapshots', 'images', 'tmp']) fs.mkdirSync(path.join(config.uploadDir, d), { recursive: true });

const rand = () => crypto.randomBytes(16).toString('hex');

function storage(sub) {
  return multer.diskStorage({
    destination: path.join(config.uploadDir, sub),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6);
      cb(null, `${rand()}${ext}`);
    },
  });
}

export const pdfUpload = multer({
  storage: storage('pdfs'),
  limits: { fileSize: config.maxPdfMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'application/pdf') return cb(new HttpError(400, 'Only PDF files are accepted'));
    cb(null, true);
  },
});

const SCAN_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
export const scanUpload = multer({
  storage: storage('scans'),
  limits: { fileSize: config.maxScanMb * 1024 * 1024, files: 20 },
  fileFilter: (_req, file, cb) => {
    if (!SCAN_TYPES.has(file.mimetype)) return cb(new HttpError(400, 'Scans must be JPG, PNG, WEBP or PDF'));
    cb(null, true);
  },
});

const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
/** Images embedded in question text (diagrams, figures). Random 128-bit names act as capability URLs. */
export const imageUpload = multer({
  storage: multer.diskStorage({
    destination: path.join(config.uploadDir, 'images'),
    filename: (_req, file, cb) => cb(null, `${rand()}${IMAGE_TYPES[file.mimetype] || ''}`),
  }),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_TYPES[file.mimetype]) return cb(new HttpError(400, 'Images must be PNG, JPG, WEBP or GIF'));
    cb(null, true);
  },
});
export const IMAGE_NAME = /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/;

/** Marks sheets (CSV / XLSX) uploaded to be filled in — kept in memory only. */
export const sheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

export function copyUpload(rel, sub) {
  if (!rel) return null;
  const ext = path.extname(rel);
  const dest = path.join(sub, `${rand()}${ext}`);
  fs.copyFileSync(absPath(rel), path.join(config.uploadDir, dest));
  return dest;
}

const MAGIC = {
  'image/gif': [[0x47, 0x49, 0x46, 0x38]],
  'application/pdf': [[0x25, 0x50, 0x44, 0x46]],
  'image/jpeg': [[0xff, 0xd8, 0xff]],
  'image/png': [[0x89, 0x50, 0x4e, 0x47]],
  'image/webp': [[0x52, 0x49, 0x46, 0x46]],
};

/** Verify the file's real bytes match its declared type; delete it if not. */
export function verifyMagic(file) {
  const fd = fs.openSync(file.path, 'r');
  const buf = Buffer.alloc(8);
  fs.readSync(fd, buf, 0, 8, 0);
  fs.closeSync(fd);
  const ok = (MAGIC[file.mimetype] || []).some((sig) => sig.every((b, i) => buf[i] === b));
  if (!ok) {
    fs.rmSync(file.path, { force: true });
    throw new HttpError(400, `${file.originalname} is not a valid ${file.mimetype} file`);
  }
}

export function relPath(abs) {
  return path.relative(config.uploadDir, abs);
}

export function absPath(rel) {
  const p = path.resolve(config.uploadDir, rel);
  if (!p.startsWith(path.resolve(config.uploadDir) + path.sep)) throw new HttpError(400, 'Bad path');
  return p;
}

export function saveSnapshot(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 250 * 1024 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const rel = path.join('snapshots', `${rand()}.jpg`);
  fs.writeFileSync(path.join(config.uploadDir, rel), buf);
  return rel;
}

export function removeFile(rel) {
  if (!rel) return;
  try { fs.rmSync(absPath(rel), { force: true }); } catch { /* ignore */ }
}
