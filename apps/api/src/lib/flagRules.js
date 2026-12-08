/**
 * Server-side canonical definitions for every proctoring flag.
 * The client detects; the server decides severity + escalation and writes the explanation,
 * so wording is consistent and students always see *why* something was flagged.
 */
import { FLAGS, FLAG_TYPES, CLIENT_FLAG_TYPES } from '@veritas/shared';

const secs = (ms) => (ms ? `${Math.round(ms / 100) / 10}s` : 'a moment');

const EXPLAIN = {
  no_face: (d) => `No face was detected in the camera for ${secs(d.durationMs)}. The system needs to see you to confirm you are the one taking the exam.`,
  multiple_faces: (d) => `${d.count || 2} faces were detected in the camera at the same time for ${secs(d.durationMs)}. Another person may be present.`,
  gaze_away: (d) => `Your head/eyes were turned ${d.direction || 'away'} from the screen for ${secs(d.durationMs)} (yaw ${d.yaw ?? '?'}°, pitch ${d.pitch ?? '?'}°).`,
  tab_switch: (d) => `The exam tab was hidden (you switched tabs or minimised the window) for ${secs(d.durationMs)}.`,
  window_blur: (d) => `Focus moved to another window or application for ${secs(d.durationMs)}.`,
  fullscreen_exit: () => 'Full-screen mode was exited during the exam. Full-screen is required for this exam.',
  posture_out_of_frame: (d) => `Your ${d.missing?.length ? d.missing.join(', ') : 'upper body'} could not be seen for ${secs(d.durationMs)}. For paper exams your head, shoulders, arms and hands must stay visible.`,
  multiple_people: (d) => `${d.count || 2} people were detected in the camera frame for ${secs(d.durationMs)}.`,
  copy_paste: (d) => `A ${d.action || 'copy/paste'} action was attempted, which is disabled for this exam.`,
  shortcut: (d) => `A blocked keyboard shortcut (${d.key || 'unknown'}) was pressed.`,
  camera_blocked: (d) => `The camera stopped providing video${d.durationMs ? ` for ${secs(d.durationMs)}` : ''} (covered, disconnected or permission revoked).`,
  identity_unverified: (d) => `The exam was started without a successful face match (${d.tries ?? 'several'} failed attempt(s)${d.bestDistance != null ? `, closest distance ${d.bestDistance} vs threshold ${d.threshold}` : ''}). Your instructor will review the photos.`,
  identity_mismatch: (d) => `A periodic identity check found a face that does not match the enrolled student (distance ${d.distance} vs threshold ${d.threshold}).`,
  monitoring_lost: (d) => `The proctoring client stopped reporting for ${d.silentSec}s while the exam was in progress (closed browser, lost connection or disabled monitoring).`,
};

export const FLAG_RULES = Object.fromEntries(FLAG_TYPES.map((t) => [t, { ...FLAGS[t], explain: EXPLAIN[t] || (() => FLAGS[t].label) }]));
export { FLAG_TYPES, CLIENT_FLAG_TYPES };

export function buildFlag(type, details, occurrence, threshold) {
  const rule = FLAG_RULES[type];
  let severity = rule.severity;
  let explanation = rule.explain(details || {});
  const repeated = occurrence >= threshold;
  if (repeated && severity !== 'high') {
    severity = 'high';
    explanation += ` This is occurrence #${occurrence} of this behaviour, so it was escalated to high severity.`;
  } else if (occurrence > 1) {
    explanation += ` (Occurrence #${occurrence}.)`;
  }
  return { severity, explanation, repeated, label: rule.label };
}
