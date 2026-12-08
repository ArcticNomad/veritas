import { NavLink } from 'react-router-dom';
import { Settings2, Radio, ClipboardCheck, BarChart3, Inbox } from 'lucide-react';

/** One consistent way to move between an exam's pages: set up → monitor → grade → results. */
export default function ExamNav({ exam, live = 0 }) {
  const base = `/teacher/exams/${exam.id}`;
  const items = [
    { to: base, label: 'Set up', icon: Settings2, end: true, tip: 'Details, question paper, questions and proctoring' },
    { to: `${base}/monitor`, label: 'Live monitor', icon: Radio, hidden: exam.status === 'draft', badge: live || null, tip: 'Watch students while they write' },
    { to: `${base}/grade`, label: 'Grade', icon: ClipboardCheck, hidden: exam.status === 'draft', tip: 'Mark one question across all students' },
    { to: `${base}/results`, label: 'Results', icon: BarChart3, hidden: exam.status === 'draft', tip: 'Scores, export to Excel, release results' },
    { to: `/teacher/review?exam=${exam.id}`, label: 'Review queue', icon: Inbox, hidden: exam.status === 'draft', tip: 'Attempts that need your attention' },
  ].filter((i) => !i.hidden);
  return (
    <nav className="-mt-2 mb-7 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-paper-2 p-1" aria-label="Exam sections">
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end} title={i.tip}
          className={({ isActive }) => `flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${isActive ? 'bg-white text-ink-900 shadow-sm' : 'text-stone-600 hover:bg-white/60 hover:text-ink-900'}`}>
          {({ isActive }) => (<>
            {isActive ? <span className="size-1.5 rounded-full bg-brand-500" /> : <i.icon className="size-4 opacity-60" />}
            {i.label}
            {i.badge ? <span className="rounded-full bg-brand-300 px-1.5 text-[10px] text-ink-900">{i.badge}</span> : null}
          </>)}
        </NavLink>
      ))}
    </nav>
  );
}
