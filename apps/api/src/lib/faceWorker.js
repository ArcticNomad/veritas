/**
 * Face-recognition worker thread. Runs TensorFlow.js (WASM) + face-api off the main thread so
 * inference never blocks the API event loop. Messages: { id, buf } -> { id, ok, result | code, message }.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';

const require = createRequire(import.meta.url);

class FaceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

let faceapi;
let tf;
let jpeg;

async function init() {
  tf = require('@tensorflow/tfjs');
  const wasm = require('@tensorflow/tfjs-backend-wasm');
  faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
  jpeg = require('jpeg-js');
  // tfjs fetches its .wasm via fetch(); serve local files so no CDN is needed.
  const wasmDir = path.dirname(require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm'));
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith(wasmDir)) return new Response(fs.readFileSync(u), { headers: { 'content-type': 'application/wasm' } });
    return origFetch(url, opts);
  };
  wasm.setWasmPaths(`${wasmDir}/`, true);
  await tf.setBackend('wasm');
  await tf.ready();
  const modelDir = path.join(path.dirname(require.resolve('@vladmandic/face-api/package.json')), 'model');
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(modelDir);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(modelDir);
  await faceapi.nets.faceRecognitionNet.loadFromDisk(modelDir);
}

async function analyze(buffer) {
  let img;
  try {
    img = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 64, maxResolutionInMP: 12 });
  } catch {
    throw new FaceError('bad_image', 'Could not read the image');
  }
  if (img.width < 160 || img.height < 120) throw new FaceError('bad_image', 'Image is too small');
  const tensor = tf.tensor3d(img.data, [img.height, img.width, 3], 'int32');
  try {
    const results = await faceapi
      .detectAllFaces(tensor, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 5 }))
      .withFaceLandmarks()
      .withFaceDescriptors();
    if (results.length === 0) throw new FaceError('no_face', 'No face found in the photo');
    if (results.length > 1) throw new FaceError('multiple_faces', 'More than one face is in the photo');
    const r = results[0];
    const box = r.detection.box;
    const faceFrac = (box.width * box.height) / (img.width * img.height);
    if (r.detection.score < 0.8 || faceFrac < 0.02) throw new FaceError('low_quality', 'Face is too small or unclear — move closer and improve lighting');
    return {
      descriptor: Array.from(r.descriptor),
      score: r.detection.score,
      box: { x: box.x / img.width, y: box.y / img.height, w: box.width / img.width, h: box.height / img.height },
    };
  } finally {
    tensor.dispose();
  }
}

init()
  .then(() => parentPort.postMessage({ type: 'ready' }))
  .catch((e) => parentPort.postMessage({ type: 'init_error', message: e.message }));

parentPort.on('message', async ({ id, buf }) => {
  try {
    const result = await analyze(Buffer.from(buf));
    parentPort.postMessage({ id, ok: true, result });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, code: e.code || 'error', message: e.message });
  }
});
