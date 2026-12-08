# Veritas — Ethical AI Exam Proctoring

Final Year Project · BS Computer Science · COMSATS University Islamabad, Lahore Campus

Veritas is an exam platform made of three apps:

| App | Default domain | Used by |
|---|---|---|
| **web** (`apps/web`) | `veritas.example.com` | Landing page, students, instructors |
| **admin** (`apps/admin`) | `admin.veritas.example.com` | Platform administrators |
| **api** (`apps/api`) | `api.veritas.example.com` | REST + Socket.IO backend for both |

What it does:
- **Identity:** students are verified by face recognition at the start of every exam.
- **Proctoring:** face recognition (identity at start + optional periodic re-checks), liveness check, browser activity and camera-covered detection. AI behaviour detection will use our own trained cheat-detector model (not yet integrated — see `apps/web/src/proctor/engine.js`).
- **Fairness:** every flag is explained, and students can appeal over chat or voice in real time.
- **Question papers:** upload a PDF — typed or scanned/photographed (OCR via Tesseract) — and Veritas splits it into questions with marks. Questions support LaTeX (KaTeX), code blocks and images.
- **Grading:** grade by question across all students (keyboard shortcuts, rubrics, common comments, hide names), then release results with feedback in one click.
- **Less noise:** a review queue ranks attempts that need attention (appeals, high flags, identity issues); low-severity flags are summarised. The live monitor is a compact table with problems pinned to the top and a sound for appeals only.
- **Reuse:** duplicate an exam or copy it to another course; a personal question bank.
- **Readiness:** students run a system check and practice exams days before; every disconnection during an exam is logged so teachers can judge load-shedding complaints (and add time if they choose).
- **Photo privacy:** when results are released, every student photo and evidence snapshot for that exam is permanently deleted (no video is ever recorded). Enrolled reference photos are visible to a teacher only while one of their exams with that student is unreleased, and to admins only during a pending re-enrollment request. Answer-sheet scans are kept as the student's written work.
- **Marks out:** Excel export with configurable columns, or upload your own marks sheet (CU Online template, .xlsx/.csv) and get it back filled in by registration number.

---

## Monorepo layout

```
veritas/
├─ apps/
│  ├─ api/            Express + Socket.IO + Knex (PostgreSQL in prod, built-in SQLite in dev)
│  │  ├─ src/app.js           HTTP app (CORS per origin, security headers, routes)
│  │  ├─ src/index.js         bootstrap: migrations, sockets, sweepers, face workers
│  │  ├─ src/db/migrations/   versioned migrations (001_initial, 002_identity_admin)
│  │  ├─ src/lib/face.js      face-recognition worker pool  (+ faceWorker.js)
│  │  ├─ src/lib/identity.js  enrollment / verification logic
│  │  ├─ src/routes/admin.js  admin API (separate auth, 2FA)
│  │  ├─ src/cli/create-admin.js
│  │  └─ test/                node:test unit + API tests
│  ├─ web/            React + Vite: landing, student, instructor
│  └─ admin/          React + Vite: admin console
├─ packages/
│  ├─ shared/         constants shared by all apps (flags, roles, statuses, default settings)
│  └─ ui/             shared React UI kit, theme, API client, confirm dialogs
├─ deploy/            Caddyfile, docker-compose.yml, Dockerfile.edge, .env.example
├─ .github/workflows/ci.yml
└─ samples/sample-midterm.pdf
```

Everything is plain JavaScript (ESM) with **npm workspaces**. The repo has **no native C++ dependencies**: dev SQLite uses Node's built-in `node:sqlite`, and face recognition runs on TensorFlow.js WASM. `npm install` therefore works on Windows, macOS and Linux without build tools.

---

## Quick start (development)

Requires **Node.js 22.13+** (or 24) and Chrome/Edge.

```bash
npm install
npm run seed          # demo data in apps/api/data (SQLite)
npm run dev           # api :4000 · web http://localhost:5173 · admin http://localhost:5174
npm run models        # optional, once: download MediaPipe models for fully offline use
npm test              # API unit + integration tests
```

Demo accounts (password `password123`):

| Who | Login |
|---|---|
| Instructor | `teacher@veritas.test` |
| Students | `student@veritas.test` (FA23-BCS-096), `sara@veritas.test` |
| Instructor awaiting approval | `pending@veritas.test` |
| Admin (admin app) | `admin@veritas.test` / `admin-password-123`. 2FA is set up on first sign-in. |

The course join code is `PF2026`. The seeded students have no face enrolled yet, so they're asked to enroll with their webcam on first sign-in.

Create real admins with the CLI. There is no admin sign-up page.
```bash
npm run create-admin -- --email you@uni.edu --name "Your Name"
npm run create-admin -- --email you@uni.edu --reset      # reset password + 2FA
```

---

## Student identity verification

```
Register ──► Enroll face (liveness: look, blink, turn) ──► 3 photos ──► server
                                                                          │ face-api: detect → landmarks → 128-d descriptor
                                                                          │ checks: exactly 1 clear face per photo,
                                                                          │         all 3 photos are the same person,
                                                                          │         face not already on another account
                                                                          ▼
                                                    encrypted photos (AES-256-GCM) + descriptors stored
Exam lobby ──► live photo (liveness) ──► server compares descriptor ──► match ≤ 0.5 ──► may start
                                                                    └─► mismatch: 3 tries, then
                                                                        strict exam → blocked
                                                                        normal exam → may start with a HIGH
                                                                        "identity not verified" flag (appealable)
During exam (optional) ──► still frame every N min ──► mismatch → HIGH "identity_mismatch" flag
```

- **Server-side matching.** Descriptors are computed on the server from the uploaded image, so a tampered client can't fake a match by sending numbers. Measured distances: the same face is about 0.13–0.37; different people are about 0.54–0.89. The threshold is `FACE_MATCH_THRESHOLD`, default 0.5.
- **Liveness** (blink and head turn) runs in the browser with MediaPipe. It deters holding up a photo or phone, and it's recorded with each check. The server match is the real control.
- **Re-enrollment needs admin approval.** Otherwise someone could swap their face onto another student's account.
- **Teacher review.** The grading screen shows the enrolled photos next to the photos captured at exam start, with the distance and result.
- **Privacy.** Photos are encrypted at rest with `FACE_ENC_KEY` and served only to the student, their course instructors and admins. Periodic checks that match are not stored. Students give explicit consent at enrollment.
- **Performance.** Inference runs in a **worker-thread pool** (`FACE_MAX_CONCURRENT`, default 2), so the API stays responsive: event-loop lag was about 12 ms during a burst of 20 verifications. Each worker handles about 2.3 verifications per second, so set the pool to CPU cores − 1.

---

## Admin app

- **Sign-in:** password, then a **TOTP authenticator code**. 2FA setup is mandatory on first sign-in.
- **Session isolation:** admin sessions use their own table, JWT secret, cookie (`SameSite=Strict`, `Path=/api/admin`) and CORS origin. The web origin can't call admin endpoints, and admin mutations are also checked against the `Origin` header.
- **Overview:** users, courses, live attempts, flags per day, identity-check outcomes, recent activity.
- **Users:** search and filter by role and status. Approve instructors, suspend (revokes all sessions instantly), reactivate, sign out everywhere, reset face enrollment, delete (typed confirmation).
- **Face re-enrollment requests:** approve or reject.
- **Courses / Exams:** read-only oversight with high-flag and identity-failure counts.
- **Audit log:** append-only record of sign-ins (including failures), approvals, suspensions, face events, identity checks, publishing, terminations and appeal decisions.
- **Administrators:** create and deactivate admins.

---

## Security summary

| Area | Control |
|---|---|
| Sessions | HttpOnly cookies. `token_version` revokes sessions on password change, suspension or "sign out everywhere". |
| CSRF | Mutations require `X-Requested-With: veritas` (forces a CORS preflight). Strict CORS allow-list per origin. |
| Admin | Separate principal, TOTP 2FA, `SameSite=Strict` path-scoped cookie, Origin check, rate limits, audit trail. |
| Instructors | Accounts need admin approval (`REQUIRE_TEACHER_APPROVAL`). |
| Biometrics | AES-256-GCM at rest, access-controlled endpoints, duplicate-face guard, re-enrollment approval. |
| Uploads | MIME allow-list, magic-byte check, random names, path-traversal guard, size limits. Face images are never written unencrypted. |
| Headers | API: `default-src 'none'`, `frame-ancestors` limited to the two front-ends, CORP `same-site`, HSTS. Front-ends: strict CSP via Caddy. |
| Proctoring integrity | Server decides severity and escalation. The heartbeat watchdog flags attempts whose client goes silent (`monitoring_lost`), which catches closed tabs and disabled JS. |

---

## Scaling

Load test (`npm run loadtest -w @veritas/api -- 200`): single node, SQLite, 200 students, each with a WebSocket and heartbeats, autosaving every ~3s and flagging every ~12s for 30s.

| | p50 | p95 | p99 | errors |
|---|---|---|---|---|
| Autosave | 3.6 ms | 11.9 ms | 24.6 ms | 0 |
| Flag | 3.5 ms | 18.1 ms | 30.3 ms | 0 |

To grow, run Postgres, then `REDIS_URL` (Socket.IO adapter, built in), then more API replicas (`docker compose up --scale api=N`), then S3/R2 for uploads, and finally a dedicated face-worker host. See [`deploy/DEPLOYMENT.md`](deploy/DEPLOYMENT.md).

---

## Testing

- `npm test`: question detector, flag escalation, face matching, encryption, auth, CSRF, admin CORS isolation, session revocation.
- CI (`.github/workflows/ci.yml`) runs the tests on **SQLite and Postgres**, builds both front-ends and builds the Docker images.
- During development the full flows were also checked end-to-end in Chrome: registration → face enrollment redirect, identity verification, exam, appeal chat, voice call, grading, paper upload, and the admin 2FA → approval → audit flow.

## Known limitations
- Liveness is client-side (a deterrent, not proof). A server-side anti-spoofing model would be the next step.
- Face-recognition accuracy should be validated on your own cohort. Tune `FACE_MATCH_THRESHOLD` using the distances shown in the admin and grading views.
- Voice calls are peer-to-peer. Add a TURN server (`VITE_ICE_SERVERS`) for restrictive networks.
