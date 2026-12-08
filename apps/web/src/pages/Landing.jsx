import { Link } from 'react-router-dom';
import {
  ArrowRight, Eye, ScanFace, AppWindow, ShieldCheck, Scale, MessageSquare, Mic, FileScan, Laptop,
  Cpu, Lock, FileSearch, Sparkles, CheckCircle2,
} from 'lucide-react';
import { Logo } from '@veritas/ui';
import { useAuth } from '../lib/auth.jsx';

function Nav() {
  const { user } = useAuth();
  return (
    <header className="absolute inset-x-0 top-0 z-20">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
        <Logo dark />
        <nav className="hidden items-center gap-8 text-sm font-medium text-stone-300 md:flex">
          <a href="#how" className="hover:text-white">How it works</a>
          <a href="#modes" className="hover:text-white">Exam modes</a>
          <a href="#fairness" className="hover:text-white">Fairness</a>
          <a href="#privacy" className="hover:text-white">Privacy</a>
        </nav>
        <div className="flex items-center gap-2">
          {user ? (
            <Link to={`/${user.role}`} className="btn bg-brand-300 text-ink-900 hover:bg-brand-200">Open dashboard <ArrowRight className="size-4" /></Link>
          ) : (
            <>
              <Link to="/login" className="btn text-white hover:bg-white/10">Sign in</Link>
              <Link to="/register" className="btn bg-brand-300 text-ink-900 hover:bg-brand-200">Get started</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function HeroMock() {
  return (
    <div className="rise relative" style={{ animationDelay: '0.25s' }}>
      <div className="absolute -inset-6 rounded-[2rem] bg-brand-400/10 blur-2xl" />
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-ink-800/80 shadow-2xl backdrop-blur">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-xs text-stone-400">
          <span className="font-mono">CSC-102 · Midterm</span>
          <span className="flex items-center gap-1.5 font-mono text-brand-300"><span className="relative size-2 rounded-full bg-brand-400 text-brand-400 pulse-ring" /> 42:18</span>
        </div>
        <div className="grid grid-cols-5 gap-0">
          <div className="col-span-3 space-y-3 p-5">
            <div className="text-[11px] font-bold uppercase tracking-widest text-stone-500">Question 4 · Short · 3 marks</div>
            <div className="text-sm text-stone-200">Define a pointer and give one example of its declaration.</div>
            <div className="h-24 rounded-xl border border-white/10 bg-white/5 p-3 font-mono text-xs text-stone-400">A pointer is a variable that stores the memory address of another variable, e.g. <span className="text-brand-300">int *p = &amp;x;</span><span className="animate-pulse">▍</span></div>
            <div className="flex gap-2">
              {['MCQ', 'MCQ', 'MCQ', 'Short', 'Short', 'Long'].map((t, i) => (
                <span key={i} className={`grid size-7 place-items-center rounded-lg text-[10px] font-bold ${i === 3 ? 'bg-brand-300 text-ink-900' : i < 3 ? 'bg-white/15 text-white' : 'bg-white/5 text-stone-500'}`}>{i + 1}</span>
              ))}
            </div>
          </div>
          <div className="col-span-2 border-l border-white/10 p-4">
            <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-gradient-to-br from-ink-700 to-ink-950">
              <div className="absolute left-1/2 top-[22%] h-[46%] w-[34%] -translate-x-1/2 rounded-[45%] border-2 border-brand-300/80" />
              <div className="scanline absolute inset-x-0 h-px bg-brand-300/60 shadow-[0_0_12px_#5eead4]" />
              <span className="absolute bottom-2 left-2 rounded bg-black/50 px-1.5 py-0.5 font-mono text-[9px] text-brand-200">identity verified</span>
            </div>
            <div className="mt-2 font-mono text-[10px] leading-relaxed text-stone-500">nothing recorded<br />live check-ins are visible to the student</div>
          </div>
        </div>
      </div>
      <div className="rise absolute -bottom-10 -left-8 w-72 rounded-2xl border border-amber-200 bg-white p-4 shadow-2xl md:-left-14" style={{ animationDelay: '0.7s' }}>
        <div className="flex items-center gap-2 text-xs font-bold text-amber-800"><AppWindow className="size-4" /> Flag · Left the exam tab · Medium</div>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-600">The exam tab was hidden for 4.2s. Nothing is decided now — add a note and keep writing; your instructor reviews it after the exam.</p>
        <div className="mt-3 flex gap-2">
          <span className="btn-sm btn bg-ink-900 text-white">Add a note</span>
          <span className="btn-sm btn border border-line text-ink-900">Why was I flagged?</span>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  { icon: FileSearch, title: 'Upload the paper', body: 'Drop in the exam PDF. Veritas reads it and sorts each question into MCQ, short or long answer — with the reason for every call — or you set it up by hand.' },
  { icon: Cpu, title: 'Students sit the exam', body: 'In the browser, in full-screen. Their face is matched to their enrolled photo, and tab switches, full-screen exits and a covered camera are flagged.' },
  { icon: Scale, title: 'Flags you can argue with', body: 'Every flag carries a plain-language explanation. Students add a note during the exam, you review flags afterwards — shared causes in one click — and they can appeal once results are out.' },
];

export default function Landing() {
  return (
    <div className="bg-paper">
      {/* HERO */}
      <section className="grain relative overflow-hidden bg-ink-900 pb-32 pt-32 text-white">
        <div className="pointer-events-none absolute -right-40 -top-40 size-[36rem] rounded-full bg-brand-500/15 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-transparent via-brand-300/40 to-transparent" />
        <Nav />
        <div className="relative mx-auto grid max-w-7xl items-center gap-16 px-6 lg:grid-cols-2">
          <div>
            <div className="rise inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-brand-200">
              <Sparkles className="size-3.5" /> Ethical AI proctoring for Pakistani universities
            </div>
            <h1 className="rise mt-6 font-display text-5xl leading-tight md:text-6xl" style={{ animationDelay: '0.08s' }}>
              Proctoring that <em className="text-brand-300">explains</em> itself.
            </h1>
            <p className="rise mt-6 max-w-xl text-lg leading-relaxed text-stone-300" style={{ animationDelay: '0.16s' }}>
              Veritas lets instructors publish exams and students take them in one place — with identity checks, browser monitoring,
              transparent flags, and a real right to appeal. No black boxes. No recordings.
            </p>
            <div className="rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: '0.24s' }}>
              <Link to="/register?role=teacher" className="btn bg-brand-300 px-6 py-3 text-ink-900 hover:bg-brand-200">I’m an instructor <ArrowRight className="size-4" /></Link>
              <Link to="/register?role=student" className="btn border border-white/20 px-6 py-3 text-white hover:bg-white/10">I’m a student</Link>
            </div>
            <div className="rise mt-10 flex flex-wrap gap-x-8 gap-y-3 text-sm text-stone-400" style={{ animationDelay: '0.32s' }}>
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-brand-300" /> Runs in Chrome, no installs</span>
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-brand-300" /> Online & paper exams</span>
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-brand-300" /> Help & announcements, live</span>
            </div>
          </div>
          <HeroMock />
        </div>
      </section>

      {/* DETECTS */}
      <section className="border-b border-line bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-line md:grid-cols-4">
          {[
            [ScanFace, 'Face recognition', 'Enrolled student only'],
            [Eye, 'Liveness check', 'Blink & head turn'],
            [AppWindow, 'Browser activity', 'Tab switches, full-screen exits'],
            [Cpu, 'Cheat-detector model', 'Coming soon'],
          ].map(([Icon, t, s]) => (
            <div key={t} className="flex items-center gap-3 px-6 py-6">
              <Icon className="size-6 shrink-0 text-brand-700" />
              <div><div className="text-sm font-bold">{t}</div><div className="text-xs text-stone-500">{s}</div></div>
            </div>
          ))}
        </div>
      </section>

      {/* HOW */}
      <section id="how" className="mx-auto max-w-7xl px-6 py-24">
        <div className="max-w-2xl">
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">How it works</div>
          <h2 className="mt-3 font-display text-5xl leading-tight">One platform, from question paper to final report.</h2>
        </div>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="card relative p-7">
              <div className="font-display text-7xl leading-none text-paper-2">0{i + 1}</div>
              <s.icon className="absolute right-7 top-7 size-6 text-brand-700" />
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* MODES */}
      <section id="modes" className="bg-paper-2/60 py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">Two exam modes</div>
          <h2 className="mt-3 max-w-2xl font-display text-5xl leading-tight">Some subjects are typed. Some need a pencil.</h2>
          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            <div className="card overflow-hidden">
              <div className="flex items-center gap-3 border-b border-line bg-white p-6">
                <div className="grid size-11 place-items-center rounded-xl bg-brand-100"><Laptop className="size-5 text-brand-800" /></div>
                <div><div className="font-bold">On-screen exam</div><div className="text-xs text-stone-500">Students answer in the browser</div></div>
              </div>
              <ul className="space-y-3 p-6 text-sm text-stone-700">
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-600" /> Radio buttons for MCQs, sized answer boxes for short and long questions</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-600" /> Answers autosave every few seconds; resume after a dropped connection</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-600" /> MCQs auto-marked; written answers graded side-by-side</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-600" /> Identity, tab and full-screen monitoring</li>
              </ul>
            </div>
            <div className="card overflow-hidden">
              <div className="flex items-center gap-3 border-b border-line bg-white p-6">
                <div className="grid size-11 place-items-center rounded-xl bg-amber-100"><FileScan className="size-5 text-amber-800" /></div>
                <div><div className="font-bold">Paper-based exam</div><div className="text-xs text-stone-500">Maths, derivations, diagrams</div></div>
              </div>
              <ul className="space-y-3 p-6 text-sm text-stone-700">
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-amber-600" /> Question paper shown on screen; students write on their own sheets</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-amber-600" /> Camera positioned so head, shoulders, arms and hands stay in frame</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-amber-600" /> Looking down to write is expected and never flagged on its own</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-amber-600" /> Timed upload window at the end for photos or a PDF scan of every page</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* FAIRNESS */}
      <section id="fairness" className="mx-auto grid max-w-7xl items-center gap-16 px-6 py-24 lg:grid-cols-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">Fairness by design</div>
          <h2 className="mt-3 font-display text-5xl leading-tight">A flag is a question, not a verdict.</h2>
          <p className="mt-5 text-stone-600">
            AI makes mistakes — a bad webcam, a sibling walking past, a power cut. Veritas treats every flag as something to be
            explained. Severity rises only when behaviour repeats, students see exactly what was recorded, and an instructor
            makes the final call.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {[
              [MessageSquare, 'Text channel', 'During the exam: help requests and announcements to everyone. After results: an appeal thread per flag.'],
              [Mic, 'Voice call', 'Instructors can call a student inside an appeal — peer-to-peer audio, no app needed.'],
            ].map(([Icon, t, b]) => (
              <div key={t} className="card p-5"><Icon className="size-5 text-brand-700" /><div className="mt-3 font-bold">{t}</div><div className="mt-1 text-sm text-stone-600">{b}</div></div>
            ))}
          </div>
        </div>
        <div className="card p-6">
          <div className="text-xs font-bold uppercase tracking-widest text-stone-500">Escalation ladder</div>
          <div className="mt-5 space-y-4">
            {[
              ['Low', 'bg-sky-500', 'Copy attempt, blocked shortcut, window focus lost'],
              ['Medium', 'bg-amber-500', 'Tab switch, full-screen exit, monitoring signal lost'],
              ['High', 'bg-rose-500', 'Face doesn’t match, camera covered — or any behaviour repeated past the threshold'],
            ].map(([l, c, d]) => (
              <div key={l} className="flex gap-4">
                <span className={`mt-1 size-3 shrink-0 rounded-full ${c}`} />
                <div><div className="font-bold">{l}</div><div className="text-sm text-stone-600">{d}</div></div>
              </div>
            ))}
          </div>
          <div className="mt-6 rounded-xl bg-paper p-4 text-sm text-stone-700">A flag is never a penalty by itself. Students explain flags with a note while writing; the instructor reviews them after the exam, and any flag that stands can be appealed once results are released.</div>
        </div>
      </section>

      {/* PRIVACY */}
      <section id="privacy" className="grain bg-ink-900 py-24 text-white">
        <div className="mx-auto max-w-7xl px-6">
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-brand-300">Privacy first</div>
          <h2 className="mt-3 max-w-3xl font-display text-5xl leading-tight">Nothing is recorded. Students always know when they’re seen.</h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              [Cpu, 'Minimal data', 'Only short event records — "left the tab for 6s" — are sent. Identity checks use single still photos, stored encrypted.'],
              [Lock, 'Evidence is opt-in', 'Snapshots and live camera check-ins are off by default. Instructors switch them on per exam, students are told before they start, and a banner shows whenever they are being viewed. Photos are deleted when results are released.'],
              [ShieldCheck, 'Locked-down backend', 'HttpOnly session cookies, CSRF checks, file-type verification and per-role access on every request.'],
            ].map(([Icon, t, b]) => (
              <div key={t} className="rounded-2xl border border-white/10 bg-white/5 p-6">
                <Icon className="size-6 text-brand-300" />
                <div className="mt-4 font-bold">{t}</div>
                <p className="mt-2 text-sm leading-relaxed text-stone-300">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-6 py-24">
        <div className="card flex flex-col items-start justify-between gap-6 bg-brand-900 p-10 text-white md:flex-row md:items-center" style={{ background: 'linear-gradient(120deg,#0d3b36,#115e59)' }}>
          <div>
            <h2 className="font-display text-4xl">Run your next exam on Veritas.</h2>
            <p className="mt-2 text-brand-100/80">Create a course, share the join code, upload your paper.</p>
          </div>
          <div className="flex gap-3">
            <Link to="/register?role=teacher" className="btn bg-white px-6 py-3 text-ink-900 hover:bg-brand-50">Create instructor account</Link>
            <Link to="/login" className="btn border border-white/30 px-6 py-3 hover:bg-white/10">Sign in</Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-stone-500">
          <Logo />
          <span>Final Year Project · Department of Computer Science · COMSATS University Islamabad, Lahore Campus</span>
        </div>
      </footer>
    </div>
  );
}
