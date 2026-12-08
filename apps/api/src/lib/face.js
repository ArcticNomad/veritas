/**
 * Server-side face recognition (identity verification).
 *
 * - Runs @vladmandic/face-api on TensorFlow.js with the WASM backend: no native build, works on any OS.
 * - SSD-MobileNetV1 detector → 68-point landmarks → ResNet-34 128-d face descriptor.
 * - Identity = Euclidean distance between descriptors (≈0.15–0.4 same person, ≥0.55 different people).
 * - Descriptors are computed on the server from uploaded JPEGs, so a tampered client cannot fake a match
 *   by sending numbers; it must present an actual face image.
 */
import { Worker } from 'node:worker_threads';
import { config } from '../config.js';

export const FACE_MODEL = 'faceapi-resnet34-v1';

export class FaceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Pool of face-recognition worker threads (see faceWorker.js). */
const pool = [];
const queue = [];
let seq = 0;
let ready = null;

function spawn() {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./faceWorker.js', import.meta.url));
    const slot = { w, busy: false, pending: new Map() };
    w.on('message', (m) => {
      if (m.type === 'ready') {
        w.unref(); // idle workers must not keep the process alive (CLI, tests)
        return resolve(slot);
      }
      if (m.type === 'init_error') return reject(new Error(m.message));
      const p = slot.pending.get(m.id);
      if (!p) return;
      slot.pending.delete(m.id);
      slot.busy = false;
      w.unref();
      if (m.ok) p.resolve(m.result);
      else p.reject(m.code === 'error' ? new Error(m.message) : new FaceError(m.code, m.message));
      drain();
    });
    w.on('error', (e) => {
      for (const p of slot.pending.values()) p.reject(e);
      slot.pending.clear();
      const i = pool.indexOf(slot);
      if (i >= 0) pool.splice(i, 1);
      reject(e);
    });
  });
}

function drain() {
  while (queue.length) {
    const slot = pool.find((s) => !s.busy);
    if (!slot) return;
    const job = queue.shift();
    slot.busy = true;
    slot.w.ref(); // keep the process alive while a job is in flight
    const id = ++seq;
    slot.pending.set(id, job);
    slot.w.postMessage({ id, buf: job.buf });
  }
}

/** Start the workers (models load once per worker). */
export function warmup() {
  ready ??= (async () => {
    const n = Math.max(1, config.face.maxConcurrent);
    const slots = await Promise.all(Array.from({ length: n }, spawn));
    pool.push(...slots);
    return true;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/**
 * Analyse one JPEG off the main thread. Resolves { descriptor, score, box } for exactly one clear face,
 * or rejects with FaceError('no_face' | 'multiple_faces' | 'low_quality' | 'bad_image').
 */
export async function analyzeJpeg(buffer) {
  await warmup();
  return new Promise((resolve, reject) => {
    queue.push({ buf: buffer, resolve, reject });
    drain();
  });
}

export function distance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

export function meanDescriptor(list) {
  const out = new Array(list[0].length).fill(0);
  for (const d of list) for (let i = 0; i < d.length; i++) out[i] += d[i] / list.length;
  return out;
}

/**
 * Compare a probe descriptor with an enrolled profile.
 * Uses the best of (mean descriptor, each enrollment shot) — robust to pose differences.
 */
export function compare(probe, profile, threshold = config.face.matchThreshold) {
  const candidates = [profile.descriptor, ...(profile.descriptors || [])];
  const d = Math.min(...candidates.map((c) => distance(probe, c)));
  return { distance: Number(d.toFixed(4)), threshold, match: d <= threshold, similarity: Math.max(0, Math.round((1 - d / 1.2) * 100)) };
}

export const isJpeg = (buf) => buf?.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
