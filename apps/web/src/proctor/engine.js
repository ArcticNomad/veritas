import { meanLuma, snapshot } from './vision.js';

const COOLDOWN_MS = 8000; // minimum gap between two flags of the same type
/** Leaving full-screen is only flagged if the student doesn't come back within this window (accidental Esc, OS pop-ups). */
export const FULLSCREEN_GRACE_MS = 15000;

/** Chromium: make Esc require press-and-hold to leave full-screen, so a stray key press doesn't. */
export function lockEscape() {
  try { navigator.keyboard?.lock?.(['Escape']).catch(() => {}); } catch { /* unsupported */ }
}

/**
 * Tracks a condition that must hold continuously for `sustainMs` before it fires once.
 * It re-arms only after the condition clears.
 */
export class Episode {
  constructor(sustainMs) { this.sustainMs = sustainMs; this.since = null; this.fired = false; }
  update(active, t) {
    if (!active) { this.since = null; this.fired = false; return null; }
    if (this.since == null) this.since = t;
    const dur = t - this.since;
    if (!this.fired && dur >= this.sustainMs) { this.fired = true; return dur; }
    return null;
  }
}

/**
 * Proctor: browser integrity signals (tab visibility, focus, full-screen, clipboard, shortcuts)
 * plus a simple camera-health check (covered / disconnected camera).
 * Emits explainable flag events; the server decides severity and escalation.
 *
 * AI behaviour detection (face count, gaze, posture, …) is intentionally NOT here yet:
 * it will come from the project's own trained cheat-detector model. Plug it in via the
 * `detector` option — see the CheatDetector contract below.
 *
 * CheatDetector contract (future):
 *   {
 *     load(): Promise<void>                       // load model weights
 *     analyze(video, t): Array<{                  // called ~5x per second
 *       type: string,                             // a client flag type from @veritas/shared FLAGS
 *       active: boolean,                          // is the behaviour present in this frame?
 *       sustainMs?: number,                       // how long it must persist before flagging
 *       details?: object, confidence?: number,
 *     }>
 *     status?(): object                           // small live status for the teacher monitor
 *   }
 */
export class Proctor {
  constructor({ video, settings, detector = null, onFlag, onStatus }) {
    this.video = video;
    this.s = settings;
    this.detector = detector;
    this.onFlag = onFlag;
    this.onStatus = onStatus;
    this.timer = null;
    this.tick = 0;
    this.lastFlag = {};
    this.status = { fullscreen: !!document.fullscreenElement, visible: !document.hidden, camera: true };
    this.ep = { camera_blocked: new Episode(3000) };
    this.hiddenAt = null;
    this.blurAt = null;
    this.fsTimer = null;
    this.fsLeftAt = null;
    this.listeners = [];
    this.paused = false;
  }

  emit(type, details = {}, confidence) {
    const t = Date.now();
    if (this.lastFlag[type] && t - this.lastFlag[type] < COOLDOWN_MS) return;
    this.lastFlag[type] = t;
    let snap;
    if (this.s.evidenceSnapshots && type !== 'copy_paste' && type !== 'shortcut' && this.video?.videoWidth) {
      try { snap = snapshot(this.video); } catch { /* ignore */ }
    }
    this.onFlag?.({ type, details, confidence: confidence != null ? Math.round(confidence * 100) / 100 : undefined, snapshot: snap, occurred_at: t });
  }

  setStatus(patch) {
    this.status = { ...this.status, ...patch };
    this.onStatus?.(this.status);
  }

  async start() {
    this.bindBrowser();
    const track = this.video?.srcObject?.getVideoTracks?.()[0];
    if (track) {
      const onEnd = () => this.emit('camera_blocked', { durationMs: 0, reason: 'camera track ended' }, 1);
      track.addEventListener('ended', onEnd);
      this.listeners.push(() => track.removeEventListener('ended', onEnd));
    }
    this.timer = setInterval(() => this.step(), 200);
    if (this.detector) await this.detector.load();
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.fsTimer);
    this.timer = null;
    this.listeners.forEach((off) => off());
    this.listeners = [];
  }

  step() {
    const v = this.video;
    if (this.paused || !v || v.readyState < 2 || !v.videoWidth) return;
    const t = performance.now();
    this.tick++;

    // camera covered / black frame (check ~1/s) — plain brightness heuristic, not AI
    if (this.tick % 5 === 0) {
      let dark = false;
      try { dark = meanLuma(v) < 14; } catch { /* ignore */ }
      const d = this.ep.camera_blocked.update(dark, t);
      if (d) this.emit('camera_blocked', { durationMs: Math.round(d), reason: 'image almost completely dark' }, 0.9);
      if (dark !== !this.status.camera) this.setStatus({ camera: !dark });
    }

    // future: custom cheat-detector model
    if (this.detector) {
      let events = [];
      try { events = this.detector.analyze(v, t) || []; } catch { return; }
      for (const e of events) {
        this.ep[e.type] ??= new Episode(e.sustainMs ?? 3000);
        const d = this.ep[e.type].update(e.active, t);
        if (d) this.emit(e.type, { ...(e.details || {}), durationMs: Math.round(d) }, e.confidence);
      }
      const st = this.detector.status?.();
      if (st) this.setStatus(st);
    }
  }

  bindBrowser() {
    const on = (target, ev, fn, opts) => {
      target.addEventListener(ev, fn, opts);
      this.listeners.push(() => target.removeEventListener(ev, fn, opts));
    };

    on(document, 'visibilitychange', () => {
      if (document.hidden) {
        this.hiddenAt = Date.now();
        this.setStatus({ visible: false });
      } else {
        const dur = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
        this.hiddenAt = null;
        this.setStatus({ visible: true });
        if (this.s.detectTabSwitch && dur > 300) this.emit('tab_switch', { durationMs: dur }, 1);
      }
    });

    on(window, 'blur', () => {
      // clicking into the embedded question-paper PDF moves focus to an iframe — that's not leaving the exam
      setTimeout(() => {
        if (!document.hidden && document.activeElement?.tagName !== 'IFRAME') this.blurAt = Date.now();
      }, 0);
    });
    on(window, 'focus', () => {
      if (this.blurAt && !document.hidden) {
        const dur = Date.now() - this.blurAt;
        if (this.s.detectTabSwitch && dur > 2000) this.emit('window_blur', { durationMs: dur }, 0.9);
      }
      this.blurAt = null;
    });

    on(document, 'fullscreenchange', () => {
      const fs = !!document.fullscreenElement;
      if (fs) {
        lockEscape();
        clearTimeout(this.fsTimer);
        this.fsTimer = null;
        this.fsLeftAt = null;
        this.setStatus({ fullscreen: true, fsGraceUntil: null });
        return;
      }
      if (!this.s.requireFullscreen) { this.setStatus({ fullscreen: false }); return; }
      // grace period: only flag if the student stays out of full-screen
      this.fsLeftAt = Date.now();
      this.setStatus({ fullscreen: false, fsGraceUntil: this.fsLeftAt + FULLSCREEN_GRACE_MS });
      clearTimeout(this.fsTimer);
      this.fsTimer = setTimeout(() => {
        if (!document.fullscreenElement) this.emit('fullscreen_exit', { durationMs: Date.now() - this.fsLeftAt }, 1);
        this.fsTimer = null;
      }, FULLSCREEN_GRACE_MS);
    });

    if (this.s.blockCopyPaste) {
      const block = (action) => (e) => {
        const target = e.target;
        e.preventDefault();
        this.emit('copy_paste', { action, field: target?.tagName?.toLowerCase() }, 1);
      };
      on(document, 'copy', block('copy'));
      on(document, 'cut', block('cut'));
      on(document, 'paste', block('paste'));
      on(document, 'contextmenu', (e) => e.preventDefault());
      on(document, 'drop', (e) => e.preventDefault());
    }

    on(window, 'keydown', (e) => {
      const k = e.key?.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const blocked =
        k === 'printscreen' || k === 'f12' ||
        (mod && ['p', 's', 'u'].includes(k)) ||
        (mod && e.shiftKey && ['i', 'j', 'c'].includes(k));
      if (blocked) {
        e.preventDefault();
        this.emit('shortcut', { key: `${mod ? (e.metaKey ? 'Cmd+' : 'Ctrl+') : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}` }, 1);
      }
    }, true);
  }
}
