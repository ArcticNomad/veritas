import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { PageLoader } from '@veritas/ui';
import Account from './pages/Account.jsx';
import FaceEnroll from './pages/student/FaceEnroll.jsx';
import { useAuth } from './lib/auth.jsx';

import Layout from './components/Layout.jsx';
import Landing from './pages/Landing.jsx';
import { Login, Register } from './pages/Auth.jsx';
import NotFound from './pages/NotFound.jsx';

import TeacherDashboard from './pages/teacher/Dashboard.jsx';
import TeacherCourses from './pages/teacher/Courses.jsx';
import CourseDetail from './pages/teacher/CourseDetail.jsx';
import TeacherExams from './pages/teacher/Exams.jsx';
import ExamEditor from './pages/teacher/ExamEditor.jsx';
import ExamMonitor from './pages/teacher/ExamMonitor.jsx';
import ExamResults from './pages/teacher/ExamResults.jsx';
import AttemptReview from './pages/teacher/AttemptReview.jsx';
import GradeByQuestion from './pages/teacher/GradeByQuestion.jsx';
import ReviewQueue from './pages/teacher/ReviewQueue.jsx';
import QuestionBank from './pages/teacher/QuestionBank.jsx';
import SystemCheckPage from './pages/student/SystemCheck.jsx';
import AppealsList from './pages/AppealsList.jsx';
import AppealDetail from './pages/AppealDetail.jsx';

import StudentDashboard from './pages/student/Dashboard.jsx';
import StudentCourses from './pages/student/Courses.jsx';
import ExamLobby from './pages/student/ExamLobby.jsx';
import ExamRoom from './pages/student/ExamRoom.jsx';
import AttemptResult from './pages/student/AttemptResult.jsx';

function PendingApproval() {
  return (
    <div className="card mx-auto mt-10 max-w-lg p-8 text-center">
      <Clock className="mx-auto size-10 text-amber-600" />
      <h1 className="mt-3 font-display text-3xl">Awaiting approval</h1>
      <p className="mt-2 text-sm text-stone-600">An administrator needs to approve your instructor account before you can create courses and exams. You’ll get a notification as soon as it’s approved.</p>
    </div>
  );
}

function RequireRole({ role, children }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (user === undefined) return <PageLoader />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (user.role !== role) return <Navigate to={`/${user.role}`} replace />;
  const exempt = loc.pathname.endsWith('/account') || loc.pathname === '/student/face';
  // students must enroll their face before using the app
  if (role === 'student' && !user.face_enrolled && !exempt) return <Navigate to="/student/face" replace />;
  return children;
}

/** Pending instructors see the shell (notifications, account) but not the teacher features. */
function TeacherGate({ children }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (user?.status === 'pending' && !loc.pathname.endsWith('/account')) return <PendingApproval />;
  return children;
}

function GuestOnly({ children }) {
  const { user } = useAuth();
  if (user === undefined) return <PageLoader />;
  if (user) return <Navigate to={`/${user.role}`} replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />

      <Route path="/teacher" element={<RequireRole role="teacher"><Layout /></RequireRole>}>
        <Route index element={<TeacherGate><TeacherDashboard /></TeacherGate>} />
        <Route path="account" element={<Account />} />
        <Route path="courses" element={<TeacherGate><TeacherCourses /></TeacherGate>} />
        <Route path="courses/:id" element={<TeacherGate><CourseDetail /></TeacherGate>} />
        <Route path="exams" element={<TeacherGate><TeacherExams /></TeacherGate>} />
        <Route path="exams/new" element={<TeacherGate><ExamEditor /></TeacherGate>} />
        <Route path="exams/:id" element={<TeacherGate><ExamEditor /></TeacherGate>} />
        <Route path="exams/:id/monitor" element={<TeacherGate><ExamMonitor /></TeacherGate>} />
        <Route path="exams/:id/results" element={<TeacherGate><ExamResults /></TeacherGate>} />
        <Route path="exams/:id/grade" element={<TeacherGate><GradeByQuestion /></TeacherGate>} />
        <Route path="review" element={<TeacherGate><ReviewQueue /></TeacherGate>} />
        <Route path="bank" element={<TeacherGate><QuestionBank /></TeacherGate>} />
        <Route path="attempts/:id" element={<TeacherGate><AttemptReview /></TeacherGate>} />
        <Route path="appeals" element={<AppealsList />} />
        <Route path="appeals/:id" element={<AppealDetail />} />
      </Route>

      {/* The exam room is full-screen, outside the app shell */}
      <Route path="/student/exams/:id/take" element={<RequireRole role="student"><ExamRoom /></RequireRole>} />
      <Route path="/student" element={<RequireRole role="student"><Layout /></RequireRole>}>
        <Route index element={<StudentDashboard />} />
        <Route path="face" element={<FaceEnroll />} />
        <Route path="system-check" element={<SystemCheckPage />} />
        <Route path="account" element={<Account />} />
        <Route path="courses" element={<StudentCourses />} />
        <Route path="exams/:id" element={<ExamLobby />} />
        <Route path="attempts/:id" element={<AttemptResult />} />
        <Route path="appeals" element={<AppealsList />} />
        <Route path="appeals/:id" element={<AppealDetail />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
