/**
 * MediaPipe loaders + per-frame analysis, used for face detection in the pre-exam system check
 * and the liveness challenge (pre-trained models). Everything runs on-device (WASM / WebGL);
 * no video frames are sent to the server.
 *
 * In-exam behaviour monitoring (gaze, posture, extra people) is NOT done here — that will be the
 * project's own trained cheat-detector model (see proctor/engine.js).
 */
import { FilesetResolver, FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';

const WASM = '/mediapipe/wasm';
const MODELS = {
  face: ['/mediapipe/models/face_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'],
  pose: ['/mediapipe/models/pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
};

async function pickModel([local, remote]) {
  try {
    const r = await fetch(local, { method: 'HEAD' });
    const ct = r.headers.get('content-type') || '';
    if (r.ok && !ct.includes('text/html')) return local;
  } catch { /* fall through */ }
  return remote;
}

let fileset;
const getFileset = () => (fileset ??= FilesetResolver.forVisionTasks(WASM));

async function create(Klass, modelKey, options) {
  const fs = await getFileset();
  const modelAssetPath = await pickModel(MODELS[modelKey]);
  try {
    return await Klass.createFromOptions(fs, { baseOptions: { modelAssetPath, delegate: 'GPU' }, runningMode: 'VIDEO', ...options });
  } catch {
    return Klass.createFromOptions(fs, { baseOptions: { modelAssetPath, delegate: 'CPU' }, runningMode: 'VIDEO', ...options });
  }
}

let faceP;
let poseP;
export const getFaceLandmarker = () => (faceP ??= create(FaceLandmarker, 'face', {
  numFaces: 3,
  outputFaceBlendshapes: true,
  minFaceDetectionConfidence: 0.5,
  minFacePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
}).catch((e) => { faceP = null; throw e; }));

export const getPoseLandmarker = () => (poseP ??= create(PoseLandmarker, 'pose', {
  numPoses: 2,
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
}).catch((e) => { poseP = null; throw e; }));

let lastTs = 0;
/** detectForVideo needs strictly increasing timestamps across calls on the same task. */
export function ts() {
  const t = performance.now();
  lastTs = t <= lastTs ? lastTs + 1 : t;
  return lastTs;
}

// ---------------- face / gaze ----------------

const bs = (cats, name) => cats?.find((c) => c.categoryName === name)?.score ?? 0;

/**
 * Head pose from landmark geometry (explainable, no black box):
 *  - yaw: where the nose tip sits between the left/right face edges (0.5 = centred)
 *  - pitch: where the nose tip sits between forehead and chin
 * Eye direction from iris blendshapes.
 */
export function analyzeFace(result, baseline = { yawRatio: 0.5, pitchRatio: 0.55 }) {
  const faces = result?.faceLandmarks || [];
  const out = { count: faces.length, yaw: null, pitch: null, eyeH: 0, eyeV: 0 };
  if (!faces.length) return out;
  // largest face = primary candidate
  let idx = 0;
  let best = -1;
  faces.forEach((f, i) => {
    const w = Math.abs(f[454].x - f[234].x);
    if (w > best) { best = w; idx = i; }
  });
  const lm = faces[idx];
  const nose = lm[1];
  const left = lm[234];
  const right = lm[454];
  const top = lm[10];
  const chin = lm[152];
  const yawRatio = (nose.x - left.x) / ((right.x - left.x) || 1e-6);
  const pitchRatio = (nose.y - top.y) / ((chin.y - top.y) || 1e-6);
  out.yawRatio = yawRatio;
  out.pitchRatio = pitchRatio;
  out.yaw = Math.round((yawRatio - baseline.yawRatio) * 140);
  out.pitch = Math.round((pitchRatio - baseline.pitchRatio) * 160); // + = looking down
  const cats = result.faceBlendshapes?.[idx]?.categories;
  if (cats) {
    out.eyeH = ((bs(cats, 'eyeLookOutLeft') + bs(cats, 'eyeLookInRight')) - (bs(cats, 'eyeLookInLeft') + bs(cats, 'eyeLookOutRight'))) / 2;
    out.eyeV = ((bs(cats, 'eyeLookUpLeft') + bs(cats, 'eyeLookUpRight')) - (bs(cats, 'eyeLookDownLeft') + bs(cats, 'eyeLookDownRight'))) / 2;
  }
  out.faceWidth = best;
  return out;
}

// ---------------- pose / posture ----------------

export const REQUIRED_POINTS = {
  head: [0],
  shoulders: [11, 12],
  elbows: [13, 14],
  hands: [15, 16],
};

const inFrame = (p) => p && (p.visibility ?? 1) > 0.5 && p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99;

export function analyzePose(result) {
  const poses = result?.landmarks || [];
  const out = { count: poses.length, missing: Object.keys(REQUIRED_POINTS), ok: false };
  if (!poses.length) return out;
  const lm = poses[0];
  out.missing = Object.entries(REQUIRED_POINTS).filter(([, ids]) => !ids.every((i) => inFrame(lm[i]))).map(([k]) => k);
  out.ok = out.missing.length === 0;
  out.landmarks = lm;
  return out;
}

// ---------------- camera brightness ----------------

let lumCanvas;
export function meanLuma(video) {
  lumCanvas ??= document.createElement('canvas');
  lumCanvas.width = 32;
  lumCanvas.height = 24;
  const ctx = lumCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, 32, 24);
  const d = ctx.getImageData(0, 0, 32, 24).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return s / (d.length / 4);
}

export function snapshot(video, w = 320) {
  const c = document.createElement('canvas');
  const h = Math.round((video.videoHeight / video.videoWidth) * w) || 240;
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.6);
}
