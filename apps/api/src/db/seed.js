import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { db, insertId, now } from './index.js';
import { migrate } from './schema.js';
import { config } from '../config.js';
import { DEFAULT_SETTINGS } from '../lib/access.js';
import { analyzePdf } from '../lib/questionDetect.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplePdf = path.resolve(__dirname, '../../../../samples/sample-midterm.pdf');

await migrate();

async function user(name, email, role, reg_no = null) {
  const found = await db('users').where({ email }).first();
  if (found) return found.id;
  return insertId('users', {
    name, email, role, reg_no, status: 'active', institution: 'COMSATS University Islamabad, Lahore',
    password_hash: await bcrypt.hash('password123', 11), created_at: now(),
  });
}

const teacherId = await user('Dr. Abid Sohail', 'teacher@veritas.test', 'teacher');
const studentIds = [
  await user('Ahmad Javaid', 'student@veritas.test', 'student', 'FA23-BCS-096'),
  await user('Sara Khan', 'sara@veritas.test', 'student', 'FA23-BCS-101'),
];

let course = await db('courses').where({ teacher_id: teacherId, code: 'CSC-102' }).first();
if (!course) {
  const id = await insertId('courses', { teacher_id: teacherId, title: 'Programming Fundamentals', code: 'CSC-102', join_code: 'PF2026', created_at: now() });
  course = await db('courses').where({ id }).first();
}
for (const sid of studentIds) {
  if (!(await db('enrollments').where({ course_id: course.id, student_id: sid }).first())) {
    await db('enrollments').insert({ course_id: course.id, student_id: sid, created_at: now() });
  }
}

// a pending instructor, to demo admin approval
await user('Dr. Pending Approval', 'pending@veritas.test', 'teacher').then((id) => db('users').where({ id }).update({ status: 'pending' }));

// demo admin — must set up 2FA at first sign-in on the admin app
if (!(await db('admins').where({ email: 'admin@veritas.test' }).first())) {
  await insertId('admins', { name: 'Platform Admin', email: 'admin@veritas.test', password_hash: await bcrypt.hash('admin-password-123', 12), created_at: now() });
}

const hasExams = await db('exams').where({ course_id: course.id }).first();
if (!hasExams) {
  const t = now();
  const pdfDir = path.join(config.uploadDir, 'pdfs');
  fs.mkdirSync(pdfDir, { recursive: true });
  const copyPdf = () => {
    const rel = path.join('pdfs', `${crypto.randomBytes(16).toString('hex')}.pdf`);
    fs.copyFileSync(samplePdf, path.join(config.uploadDir, rel));
    return rel;
  };

  // Online exam: questions auto-detected from the sample PDF
  const onlineId = await insertId('exams', {
    course_id: course.id, title: 'Midterm — Online (auto-detected)', instructions: 'Attempt all questions. Your answers save automatically.',
    mode: 'online', status: 'published', detection_mode: 'auto', start_at: t - 3600e3, end_at: t + 14 * 86400e3,
    duration_min: 60, upload_grace_min: 10, pdf_path: copyPdf(), pdf_name: 'sample-midterm.pdf',
    settings: JSON.stringify(DEFAULT_SETTINGS), created_at: t,
  });
  const analysis = await analyzePdf(fs.readFileSync(samplePdf));
  const keys = [2, 1, 1];
  for (const [i, q] of analysis.questions.entries()) {
    await db('questions').insert({
      exam_id: onlineId, position: i + 1, type: q.type, text: q.text, options: JSON.stringify(q.options),
      correct_option: q.type === 'mcq' ? q.correct_option ?? keys[i] ?? 0 : null, marks: q.marks, detect_meta: JSON.stringify(q.detect_meta),
    });
  }

  // Paper exam: students write on paper, camera watches posture, then upload scans
  await insertId('exams', {
    course_id: course.id, title: 'Quiz 2 — Paper-based (write & scan)', instructions: 'Write your answers on plain A4 sheets. Keep your head, shoulders, arms and hands visible to the camera the whole time. When you finish, photograph every page and upload.',
    mode: 'paper', status: 'published', detection_mode: 'manual', start_at: t - 3600e3, end_at: t + 14 * 86400e3,
    duration_min: 45, upload_grace_min: 15, pdf_path: copyPdf(), pdf_name: 'sample-midterm.pdf',
    settings: JSON.stringify({ ...DEFAULT_SETTINGS, detectGaze: false, detectNoFace: false }), created_at: t,
  });
}

console.log('Seeded. Logins (password: password123):');
console.log('  teacher@veritas.test   (teacher)');
console.log('  student@veritas.test   (student)');
console.log('  sara@veritas.test      (student)');
console.log('  pending@veritas.test   (teacher awaiting admin approval)');
console.log('Admin app: admin@veritas.test / admin-password-123 (sets up 2FA on first sign-in)');
console.log(`  Course join code: ${course.join_code}`);
await db.destroy();
