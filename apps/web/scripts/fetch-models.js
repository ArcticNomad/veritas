// Optional: download MediaPipe models locally (otherwise they load from Google's CDN at runtime).
import fs from 'node:fs';
const models = {
  'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'pose_landmarker_lite.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};
const out = new URL('../public/mediapipe/models/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
for (const [name, url] of Object.entries(models)) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  fs.writeFileSync(new URL(name, out), Buffer.from(await res.arrayBuffer()));
  console.log('saved', name);
}
