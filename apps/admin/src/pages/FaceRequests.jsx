import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScanFace } from 'lucide-react';
import { PageHeader, PageLoader, ErrorBox, Empty, Tabs, useLoad, useToast, useConfirm, ago } from '@veritas/ui';
import { api, adminUrl } from '../api.js';

export default function FaceRequests() {
  const [status, setStatus] = useState('pending');
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.get(`/face-requests?status=${status}`).then((d) => d.requests), [status]);

  const decide = async (r, decision) => {
    const note = await confirm({
      title: decision === 'approved' ? `Allow ${r.name} to re-enroll?` : `Reject ${r.name}'s request?`,
      body: decision === 'approved' ? 'Their current photos stay active until they capture new ones.' : undefined,
      input: { label: 'Note to the student (optional)' },
      confirmLabel: decision === 'approved' ? 'Approve' : 'Reject',
      danger: decision === 'rejected',
    });
    if (note === null) return;
    try {
      await api.post(`/face-requests/${r.id}/decide`, { decision, note });
      toast.success(`Request ${decision}`);
      reload();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Identity" title="Face re-enrollment requests" subtitle="Students can’t replace their enrolled face themselves — this stops someone else enrolling in their place." />
      <Tabs value={status} onChange={setStatus} tabs={[{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'All' }]} />
      {loading && !data ? <PageLoader /> : error ? <ErrorBox error={error} onRetry={reload} /> : data.length === 0 ? (
        <Empty icon={ScanFace} title="Nothing here" />
      ) : (
        <div className="space-y-3">
          {data.map((r) => (
            <div key={r.id} className="card flex flex-wrap items-center gap-4 p-4">
              <img src={adminUrl(`/users/${r.user_id}/face/0`)} alt="" className="size-16 rounded-xl object-cover ring-1 ring-line" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
              <div className="min-w-0 flex-1">
                <Link to={`/users/${r.user_id}`} className="font-semibold hover:text-brand-700">{r.name}</Link>
                <span className="ml-2 text-xs text-stone-500">{r.email}{r.reg_no && ` · ${r.reg_no}`}</span>
                <p className="mt-1 text-sm text-stone-700">“{r.reason}”</p>
                <p className="text-xs text-stone-400">{ago(r.created_at)}{r.decision_note && ` · note: ${r.decision_note}`}</p>
              </div>
              {r.status === 'pending' ? (
                <div className="flex gap-2">
                  <button className="btn-brand btn-sm" onClick={() => decide(r, 'approved')}>Approve</button>
                  <button className="btn-outline btn-sm text-rose-700" onClick={() => decide(r, 'rejected')}>Reject</button>
                </div>
              ) : <span className="chip bg-paper-2 capitalize text-stone-700">{r.status}</span>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
