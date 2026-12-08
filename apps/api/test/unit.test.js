import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzePdf, classify } from '../src/lib/questionDetect.js';
import { buildFlag } from '../src/lib/flagRules.js';
import { compare, distance, meanDescriptor } from '../src/lib/face.js';
import { encrypt, decrypt } from '../src/lib/secure.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('question detector: sample midterm → 3 MCQ, 3 short, 3 long with marks and key', async () => {
  const r = await analyzePdf(fs.readFileSync(path.join(here, '../../../samples/sample-midterm.pdf')));
  assert.deepEqual(r.summary, { mcq: 3, short: 3, long: 3 });
  const q1 = r.questions[0];
  assert.equal(q1.type, 'mcq');
  assert.equal(q1.options.length, 4);
  assert.equal(q1.correct_option, 2); // "Answer: c"
  assert.equal(r.questions[6].marks, 8);
  assert.ok(r.questions.every((q) => q.detect_meta.reasons.length > 0), 'every decision is explained');
});

test('classifier: cue words and marks', () => {
  assert.equal(classify({ text: 'Explain the working of TCP congestion control in detail', options: [], marks: 10, subparts: 0 }).type, 'long');
  assert.equal(classify({ text: 'Define an operating system.', options: [], marks: 2, subparts: 0 }).type, 'short');
  assert.equal(classify({ text: 'Pick one', options: ['a', 'b', 'c'], marks: 1, subparts: 0 }).type, 'mcq');
});

test('flags escalate to high on repeat', () => {
  assert.equal(buildFlag('gaze_away', { durationMs: 4000 }, 1, 3).severity, 'low');
  const third = buildFlag('gaze_away', { durationMs: 4000 }, 3, 3);
  assert.equal(third.severity, 'high');
  assert.equal(third.repeated, true);
  assert.match(third.explanation, /escalated/);
});

test('face compare uses best of mean and per-shot descriptors', () => {
  const a = Array(128).fill(0);
  const b = Array(128).fill(0).map((_, i) => (i === 0 ? 0.3 : 0));
  const far = Array(128).fill(0.1);
  assert.equal(distance(a, b), 0.3);
  const profile = { descriptor: meanDescriptor([a, b]), descriptors: [a, b] };
  assert.equal(compare(b, profile, 0.5).match, true);
  assert.equal(compare(far, profile, 0.5).match, false);
});

test('AES-GCM round trip and tamper detection', () => {
  const blob = encrypt(Buffer.from('face-photo-bytes'));
  assert.equal(decrypt(blob).toString(), 'face-photo-bytes');
  blob[blob.length - 1] ^= 1;
  assert.throws(() => decrypt(blob));
});
