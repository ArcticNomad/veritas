import { useState } from 'react';
import { Library, Search, Trash2, Tag } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { PageHeader, PageLoader, ErrorBox, Empty, QTypeBadge, QTYPE, useToast, useConfirm, useDebounced, fmtDate } from '@veritas/ui';
import RichText from '../../components/RichText.jsx';

export default function QuestionBank() {
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const term = useDebounced(q, 250);
  const { data, error, loading, reload, setData } = useLoad(() => api.get(`/bank?q=${encodeURIComponent(term)}&type=${type}`), [term, type]);

  const del = async (item) => {
    if (!(await confirm({ title: 'Delete from bank?', body: 'Exams that already use this question keep their copy.', confirmLabel: 'Delete', danger: true }))) return;
    await api.del(`/bank/${item.id}`);
    setData((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== item.id) }));
  };
  const saveTags = async (item, tags) => {
    if (tags === item.tags) return;
    try {
      await api.put(`/bank/${item.id}`, { tags });
      setData((d) => ({ ...d, questions: d.questions.map((x) => (x.id === item.id ? { ...x, tags } : x)) }));
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Reuse" title="Question bank"
        subtitle="Questions you saved from any exam. Add them to a new exam from the Questions tab → From question bank. To reuse a whole exam (another section, next semester), use Duplicate on the exam." />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Search text, tags or source exam…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input w-40" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {Object.entries(QTYPE).map(([k, v]) => <option key={k} value={k}>{v.long}</option>)}
        </select>
      </div>
      {loading && !data ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.questions.length === 0 ? (
        <Empty icon={Library} title={term || type ? 'No matches' : 'Your bank is empty'} body="In any exam’s Questions tab, click the bookmark icon on a question to save it here." />
      ) : (
        <div className="space-y-3">
          {data.questions.map((x) => (
            <div key={x.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <QTypeBadge type={x.type} />
                <span className="text-stone-500">{x.marks} marks</span>
                {x.rubric?.criteria?.length > 0 && <span className="chip bg-paper-2 text-stone-600">rubric · {x.rubric.criteria.length} criteria</span>}
                {x.source && <span className="text-stone-400">from {x.source}</span>}
                <span className="text-stone-400">· {fmtDate(x.created_at)}</span>
                <button className="ml-auto text-stone-300 hover:text-rose-600" onClick={() => del(x)} aria-label="Delete"><Trash2 className="size-4" /></button>
              </div>
              <RichText text={x.text} className="mt-2 text-sm" />
              {x.type === 'mcq' && (
                <ol className="mt-2 space-y-0.5 text-sm text-stone-700">
                  {x.options.map((o, i) => <li key={i} className={x.correct_option === i ? 'font-semibold text-emerald-700' : ''}>{String.fromCharCode(97 + i)}) <RichText inline text={o} /></li>)}
                </ol>
              )}
              <label className="mt-3 flex items-center gap-2 text-xs text-stone-500">
                <Tag className="size-3.5" />
                <input className="w-full border-0 border-b border-transparent bg-transparent py-0.5 outline-none focus:border-line" placeholder="Add tags (e.g. chapter 3, filters)" defaultValue={x.tags}
                  onBlur={(e) => saveTags(x, e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              </label>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
