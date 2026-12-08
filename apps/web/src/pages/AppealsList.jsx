import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquareWarning, MessagesSquare } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad, useSocketEvent } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHeader, PageLoader, ErrorBox, Empty, SeverityBadge, Tabs } from '@veritas/ui';
import { ago } from '@veritas/ui';

const STATUS = { open: 'bg-violet-100 text-violet-800', accepted: 'bg-emerald-100 text-emerald-800', rejected: 'bg-rose-100 text-rose-800' };

export default function AppealsList() {
  const { user } = useAuth();
  const [filter, setFilter] = useState('open');
  const { data, error, loading, reload } = useLoad(() => api.get('/appeals').then((d) => d.appeals));
  useSocketEvent('appeal:new', reload);
  useSocketEvent('notification', (n) => n.type?.startsWith('appeal') && reload());
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const list = data.filter((a) => filter === 'all' || a.status === filter);
  const count = (s) => data.filter((a) => a.status === s).length;

  return (
    <>
      <PageHeader eyebrow={user.role === 'teacher' ? 'Instructor' : 'Student'} title={user.role === 'teacher' ? 'Appeals' : 'My appeals'}
        subtitle={user.role === 'teacher' ? 'Students contesting a proctoring flag. Talk it through, then accept or reject.' : 'Flags you have contested, and your instructor’s decisions.'} />
      <Tabs value={filter} onChange={setFilter} tabs={[
        { value: 'open', label: 'Open', count: count('open') },
        { value: 'accepted', label: 'Accepted', count: count('accepted') },
        { value: 'rejected', label: 'Rejected', count: count('rejected') },
        { value: 'all', label: 'All', count: data.length },
      ]} />
      {list.length === 0 ? <Empty icon={MessageSquareWarning} title="No appeals here" /> : (
        <div className="card divide-y divide-line">
          {list.map((a) => (
            <Link key={a.id} to={`/${user.role}/appeals/${a.id}`} className="flex flex-wrap items-center gap-4 px-5 py-4 hover:bg-paper">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {user.role === 'teacher' && <span className="font-semibold">{a.student_name}</span>}
                  <span className="text-sm text-stone-700">{a.flag_label}</span>
                  <SeverityBadge severity={a.flag_severity} />
                  {['in_progress', 'uploading'].includes(a.attempt_status) && <span className="chip bg-brand-100 text-brand-800">exam live</span>}
                </div>
                <div className="mt-1 truncate text-xs text-stone-500">“{a.reason}”</div>
                <div className="text-[11px] text-stone-400">{a.exam_title} · {ago(a.created_at)}</div>
              </div>
              <span className="flex items-center gap-1 text-xs text-stone-500"><MessagesSquare className="size-3.5" />{a.message_count}</span>
              <span className={`chip capitalize ${STATUS[a.status]}`}>{a.status}</span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
