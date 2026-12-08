/** Express app (no listening, no timers) — imported by index.js and by tests. */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { db } from './db/index.js';
import { errorHandler, ah, HttpError } from './lib/http.js';
import { requireAuth } from './lib/auth.js';
import { absPath, IMAGE_NAME } from './lib/uploads.js';
import { iceServersFor } from './lib/rtc.js';
import { examWindow } from './lib/access.js';
import authRoutes from './routes/auth.js';
import courseRoutes, { studentCourses, systemCheck } from './routes/courses.js';
import bankRoutes from './routes/bank.js';
import replyRoutes from './routes/replies.js';
import examRoutes from './routes/exams.js';
import attemptRoutes, { studentExams } from './routes/attempts.js';
import appealRoutes from './routes/appeals.js';
import notificationRoutes from './routes/notifications.js';
import { myFace, examIdentity, facePhotos } from './routes/identity.js';
import adminRoutes from './routes/admin.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// ---- CORS: the web app and the admin app live on different origins ----
// Admin endpoints accept only the admin origin; everything else only the web origin(s).
const webOrigins = [config.webOrigin, ...config.extraOrigins];
app.use(cors((req, cb) => {
  const allowed = req.path.startsWith('/api/admin') ? [config.adminOrigin] : webOrigins;
  const origin = req.get('Origin');
  cb(null, {
    origin: origin && allowed.includes(origin) ? origin : false,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Requested-With'],
    maxAge: 600,
  });
}));

// ---- security headers for a JSON/file API ----
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'none'"],
      // PDFs / scans are embedded by the web app (iframe/img) from another subdomain
      'frame-ancestors': [config.webOrigin, config.adminOrigin, ...config.extraOrigins],
      'img-src': ["'self'"],
      'style-src': ["'unsafe-inline'"], // Chrome's built-in PDF viewer
      'object-src': ["'self'"],
    },
  },
  crossOriginResourcePolicy: { policy: 'same-site' }, // allow <img>/<iframe> from sibling subdomains only
  crossOriginEmbedderPolicy: false,
  frameguard: false, // superseded by CSP frame-ancestors above
  hsts: config.https ? { maxAge: 15552000, includeSubDomains: true } : false,
}));
app.use(express.json({ limit: '600kb' }));
app.use(cookieParser());

// CSRF: state-changing calls must carry our custom header (forces a CORS preflight cross-site).
app.use('/api', (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'veritas') return next(new HttpError(403, 'Missing CSRF header'));
  next();
});

app.get('/api/rtc/ice', requireAuth, ah(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ iceServers: iceServersFor(req.user.id) });
}));

app.get('/api/health', ah(async (_req, res) => {
  await db.raw('select 1');
  res.json({ ok: true, time: Date.now() });
}));

app.use('/api/auth', authRoutes);
app.use('/api/me/face', myFace);
app.use('/api/courses', courseRoutes);
app.use('/api/student/courses', studentCourses);
app.use('/api/student/system-check', systemCheck);
app.use('/api/bank', bankRoutes);
app.use('/api/replies', replyRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/student/exams', examIdentity);
app.use('/api/student/exams', studentExams);
app.use('/api/attempts', attemptRoutes);
app.use('/api/appeals', appealRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/review', facePhotos);
app.use('/api/admin', adminRoutes);

// Exam question-paper PDF: teacher who owns it, or an enrolled student with an active attempt.
app.get('/api/files/exams/:id/paper.pdf', requireAuth, ah(async (req, res) => {
  const exam = await db('exams as e').join('courses as c', 'c.id', 'e.course_id').where('e.id', req.params.id).select('e.*', 'c.teacher_id').first();
  if (!exam?.pdf_path) throw new HttpError(404, 'No question paper');
  if (req.user.role === 'teacher') {
    if (exam.teacher_id !== req.user.id) throw new HttpError(404, 'No question paper');
  } else {
    const attempt = await db('attempts').where({ exam_id: exam.id, student_id: req.user.id }).first();
    const allowed = attempt && (['in_progress', 'uploading'].includes(attempt.status) || exam.results_published);
    if (!allowed || (attempt.status === 'in_progress' && examWindow(exam) === 'closed')) throw new HttpError(403, 'The paper is only available during your attempt');
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="question-paper.pdf"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(absPath(exam.pdf_path));
}));

// Images embedded in questions. Random 128-bit names; any signed-in user holding the link may load it.
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
app.get('/api/files/images/:name', requireAuth, ah(async (req, res) => {
  const m = IMAGE_NAME.exec(req.params.name);
  if (!m) throw new HttpError(404, 'Not found');
  res.setHeader('Content-Type', IMAGE_MIME[m[1]]);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(absPath(`images/${req.params.name}`), (err) => { if (err && !res.headersSent) res.status(404).end(); });
}));

app.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
app.use(errorHandler);

export default app;
