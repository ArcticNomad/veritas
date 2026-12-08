import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHeader, PageLoader, ErrorBox } from '@veritas/ui';
import AppealThread from '../components/AppealThread.jsx';
import FlagList from '../components/FlagList.jsx';
import { fmtDateTime } from '@veritas/ui';

export default function AppealDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const { appeal } = await api.get(`/appeals/${id}`);
    const attempt = await api.get(`/attempts/${appeal.attempt_id}`);
    return { appeal, attempt };
  }, [id]);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { appeal, attempt } = data;

  return (
    <>
      <PageHeader back={{ to: `/${user.role}/appeals`, label: 'Appeals' }} eyebrow={appeal.exam_title}
        title={user.role === 'teacher' ? `Appeal from ${appeal.student_name}` : 'Your appeal'}
        subtitle={`Filed ${fmtDateTime(appeal.created_at)}`}
        actions={user.role === 'teacher'
          ? <Link className="btn-outline" to={`/teacher/attempts/${appeal.attempt_id}`}>Open attempt</Link>
          : <Link className="btn-outline" to={`/student/attempts/${appeal.attempt_id}`}>View attempt</Link>} />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3"><AppealThread appealId={id} onResolved={reload} /></div>
        <aside className="lg:col-span-2">
          <div className="card p-4">
            <div className="mb-1 font-bold">Student’s statement</div>
            <p className="mb-4 whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm">{appeal.reason}</p>
            <div className="mb-3 font-bold">All flags in this attempt</div>
            <div className="max-h-[55vh] overflow-auto pr-1">
              <FlagList flags={attempt.flags} appeals={attempt.appeals} attemptId={appeal.attempt_id} role={user.role} compact />
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
