/**
 * Constants shared by the API, the web app and the admin app.
 * Keep this file dependency-free so it runs in Node and in the browser.
 */

export const ROLES = Object.freeze({ TEACHER: 'teacher', STUDENT: 'student' });

export const USER_STATUS = Object.freeze({
  ACTIVE: 'active',
  PENDING: 'pending', // teacher awaiting admin approval
  SUSPENDED: 'suspended',
});

export const EXAM_MODES = Object.freeze({ ONLINE: 'online', PAPER: 'paper' });
export const EXAM_STATUS = Object.freeze({ DRAFT: 'draft', PUBLISHED: 'published', CLOSED: 'closed' });
export const ATTEMPT_STATUS = Object.freeze({
  IN_PROGRESS: 'in_progress',
  UPLOADING: 'uploading',
  SUBMITTED: 'submitted',
  TERMINATED: 'terminated',
});
export const QUESTION_TYPES = Object.freeze({ MCQ: 'mcq', SHORT: 'short', LONG: 'long' });

/** Canonical proctoring flags: label + base severity. The API adds explanations and escalation. */
export const FLAGS = Object.freeze({
  no_face: { label: 'Face not visible', severity: 'medium' },
  multiple_faces: { label: 'Multiple faces', severity: 'high' },
  gaze_away: { label: 'Looking away from screen', severity: 'low' },
  tab_switch: { label: 'Left the exam tab', severity: 'medium' },
  window_blur: { label: 'Exam window lost focus', severity: 'low' },
  fullscreen_exit: { label: 'Exited full-screen', severity: 'medium' },
  posture_out_of_frame: { label: 'Posture out of frame', severity: 'medium' },
  multiple_people: { label: 'Another person in frame', severity: 'high' },
  copy_paste: { label: 'Copy / paste attempt', severity: 'low' },
  shortcut: { label: 'Blocked shortcut', severity: 'low' },
  camera_blocked: { label: 'Camera unavailable', severity: 'high' },
  // identity — raised by the server only
  identity_unverified: { label: 'Identity not verified', severity: 'high', serverOnly: true },
  identity_mismatch: { label: 'Face does not match student', severity: 'high', serverOnly: true },
  monitoring_lost: { label: 'Proctoring signal lost', severity: 'medium', serverOnly: true },
});
export const FLAG_TYPES = Object.freeze(Object.keys(FLAGS));
export const CLIENT_FLAG_TYPES = Object.freeze(FLAG_TYPES.filter((t) => !FLAGS[t].serverOnly));
export const flagLabel = (type) => FLAGS[type]?.label || type;

export const SEVERITIES = Object.freeze(['low', 'medium', 'high']);

export const IDENTITY_STATUS = Object.freeze({
  NOT_REQUIRED: 'not_required',
  VERIFIED: 'verified',
  UNVERIFIED: 'unverified', // student continued after failed checks — high flag raised
});

/** Default proctoring settings for a new exam. */
export const DEFAULT_EXAM_SETTINGS = Object.freeze({
  requireFullscreen: true,
  detectTabSwitch: true,
  detectMultipleFaces: true,
  detectNoFace: true,
  detectGaze: true,
  detectPosture: true,
  blockCopyPaste: true,
  evidenceSnapshots: false,
  gazeSensitivity: 'medium',
  repeatThreshold: 3,
  autoTerminateHighFlags: 0,
  // identity
  requireIdentity: true, // face must match the enrolled photo before starting
  strictIdentity: false, // true = cannot start without a match; false = may continue with a high flag
  periodicIdentityChecks: false, // re-verify a still frame every N minutes during the exam
  identityCheckMinutes: 10,
  allowCameraView: false, // teacher may open a live camera check-in (one student at a time, student is told, never recorded)
});

export const FACE = Object.freeze({
  ENROLL_SHOTS: 3,
  MAX_VERIFY_TRIES: 3,
});

export const AUDIT_ACTIONS = Object.freeze([
  'auth.login', 'auth.login_failed', 'auth.register', 'auth.password_changed',
  'admin.login', 'admin.login_failed', 'admin.totp_enabled', 'admin.created', 'admin.deactivated',
  'user.approved', 'user.suspended', 'user.reactivated', 'user.deleted', 'user.role_changed',
  'face.enrolled', 'face.reset', 'face.reenroll_requested', 'face.reenroll_approved', 'face.reenroll_rejected',
  'identity.verified', 'identity.failed', 'identity.bypassed', 'identity.mismatch',
  'exam.published', 'exam.closed', 'exam.deleted', 'results.published',
  'attempt.terminated', 'attempt.extended', 'appeal.resolved',
  'exam.duplicated', 'grades.exported', 'media.purged', 'flags.reviewed', 'exam.announcement', 'camera.viewed',
]);
