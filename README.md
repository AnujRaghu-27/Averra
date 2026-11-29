# Averra — Automated Student Attendance Monitoring & Analysis System

Averra is a full-stack mobile-first attendance monitoring and academic analytics system built with **React Native (Expo + Expo Router)** and a **Node.js + Express** backend using **atomic JSON file-based persistence**. Designed for a college campus workflow (such as Newton School of Technology), Averra enforces institution-managed provisioning across **Admin**, **Teacher**, and **Student** roles without external databases or ML dependencies.

---

## Demo Credentials

> **Testing Only:** These demo accounts and seeded sample records are strictly for testing and evaluating Averra. Demo accounts are isolated in an `isDemo` sandbox and must **never** be used for real institutional data. Real institutional accounts with matching IDs or emails are never overwritten by demo seeding.

### Demo Teacher (Teacher / Institution Login)
- **Email:** `demo.teacher@averra.edu`
- **Password:** `Teacher@123`

### Demo Student (Student Login)
- **Student ID:** `stu26a0001`
- **Email:** `stu26a0001@averra.edu`
- **Password:** `Student@123`

**Seeded Demo Data & Reset:**
When `ENABLE_DEMO_SEED=true` is configured in `backend/.env` with valid demo credentials, starting the backend (or running `cd backend && npm run seed-demo`) seeds isolated sample classes (`Data Structures & Algorithms`, `Operating Systems`, `Computer Networks`) and attendance sessions for testing dashboards and attendance workflows. Run `cd backend && npm run reset-demo` at any time to wipe only `isDemo` data and re-seed a clean demo state without touching institutional accounts.

---

## Problem Statement & Objectives

Manual roll calls and static attendance sheets suffer from proxy submissions, fragmented spreadsheets, slow roster onboarding, and inconsistent attendance percentage calculations. Averra solves these issues with:

- **Controlled Account Provisioning:** No public self-registration. Administrators provision Teachers and Students, assign Teacher credentials, auto-allocate sequential Student IDs (`stuYYaNNNN`) and `@averra.edu` emails, and import student rosters in bulk from documents.
- **Frictionless Institution-Wide Classes:** Teachers create classes using only **Subject Name** and **Topic Being Taught**—no separate class joining codes required. All active classes are automatically visible to all active students.
- **Anti-Proxy Rotating Session Codes:** Live attendance sessions generate 6-digit OTPs that automatically rotate on configurable intervals (15s / 30s / 60s presets in UI; 2s–300s enforced on server) with strict backend expiry, duplicate-submission blocking, and session-end lockouts.
- **Accurate Attendance Analytics:** Overall and class-wise percentages include every session across all institution classes (including missed/absent sessions), with audit-logged Teacher corrections and CSV report exports.

---

## Key Features by Role

### Admin Role
- **Admin Dashboard (`admin-portal/dashboard`):** Live counts for Total Teachers, Total Students, Active Accounts, Inactive Accounts, and recently created accounts.
- **Teacher Management (`admin-portal/teachers`, `admin-portal/teacher-details`):** Create Teachers, search by name/ID/email, filter by active/inactive status, view details, activate/deactivate accounts, and reset passwords.
- **Student Management (`admin-portal/students`, `admin-portal/student-details`):** Create Student accounts from Full Name only with automatic sequential Student ID (`stu26a0001`), institutional email (`stu26a0001@averra.edu`), and initial password (`stu26a0001`); search, paginate, toggle status, and reset Student passwords back to ID-based initial credentials.
- **Bulk Student Import (`admin-portal/import-students`):** Upload `.csv`, `.doc`, `.docx` (tables and plain text), or `.pdf` (text, tables, and scanned PDF OCR via Ghostscript + Tesseract); preview summary counts, filter issues, edit names inline, remove rows, revalidate on server, commit atomically with idempotency keys, and share/download a temporary CSV credential report (automatically cleared afterward).
- **Admin Settings (`admin-portal/settings`):** View account overview and institution policy defaults, update Admin profile (`name`, `email`), change Admin password (with token revocation), and sign out securely.

### Teacher Role
- **Teacher Dashboard (`teacher-dashboard`):** Live metrics (Total Classes, Students, Active Sessions, Total Sessions), live active session cards, quick actions for creating classes and starting attendance, recent session activity, notification badge, and optional Change Password link.
- **Class Management (`teacher-portal/classes`, `teacher-portal/class-details`):** Create classes (`Subject Name` + `Topic`), search/filter active vs. archived classes, edit details, archive/restore, delete inactive classes, view student class percentages, and start/resume attendance sessions.
- **Live Session Monitor (`teacher-portal/session`):** Display the active rotating 6-digit OTP with live countdown synced to `codeExpiresAt`, manually rotate code, track Present vs. Waiting/Absent rosters, end sessions (materializing Absent rows for unmarked active students), and apply audit-logged attendance corrections (Present ↔ Absent with required reason).
- **Attendance Reports (`teacher-portal/reports`):** View class-wise attendance percentages, student breakdown, session breakdown, and export/share RFC-4180 CSV reports.
- **Notifications (`teacher-portal/notifications`):** In-app alert center for session start/end updates with device notification permission management.

### Student Role
- **Student Dashboard (`student-dashboard`):** Profile summary, open attendance sessions callout, overall attendance percentage and counts, institution class cards with per-class metrics (`attended/total • %`), recent attendance history, notification center badge, and optional Change Password link.
- **All Institution Classes (`student-portal/classes`, `student-portal/class-details`):** Automatically view every active class across the institution, inspect instructor details, see live session availability, and review class-specific attendance history without joining codes.
- **Live Attendance Marking (`student-portal/mark-attendance`):** Select an active attendance session, see current code window countdown, submit the 6-digit OTP code, receive instant confirmation, and see clear server-enforced errors for invalid, expired, duplicate, or closed-session submissions.
- **Attendance History (`student-portal/attendance`):** Inspect overall attendance percentage, per-class percentage cards, `All` / `Present` / `Absent` filters, and Teacher correction audit notes.
- **Notifications (`student-portal/notifications`):** View open-session alerts, attendance confirmations, and record updates, with OS permission fallback handling.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Mobile App** | React Native (`0.88.1`), Expo (`~58.1.0`), Expo Router (`~58.0.33`), JavaScript (ES Modules, no TypeScript) |
| **Device & Native Modules** | `expo-secure-store`, `expo-notifications`, `expo-document-picker`, `expo-file-system`, `expo-sharing`, `expo-symbols`, `expo-constants` |
| **Backend Server** | Node.js, Express (`^4.21.2`), Helmet (`^8.1.0`), CORS (`^2.8.5`), `dotenv` (`^16.4.7`) |
| **Authentication & Security** | JSON Web Tokens (`jsonwebtoken` `^9.0.2`), `bcryptjs` (`^3.0.2`), JTI token revocation store |
| **Document Parsing & OCR** | `multer` (`^2.5.0`), `csv-parse` (`^7.0.3`), `mammoth` (`^1.13.0`), `word-extractor` (`^1.0.4`), `pdf-parse` (`^2.4.5`), Ghostscript (`gs`), Tesseract (`tesseract`) |
| **Storage** | Atomic JSON file persistence (`accounts.json`, `attendance.json`, `revoked-tokens.json`) — zero external databases |
| **Testing** | Node.js built-in test runner (`node --test`) |

---

## Architecture & Storage

### Project Architecture

```text
Expo React Native Mobile App (mobile/src/)
  ├── Expo Router Screens (mobile/src/app/*)
  ├── Role Guards & Shared UI (mobile/src/components/*, mobile/src/hooks/*)
  ├── Auth Context & SecureStore Sessions (mobile/src/context/AuthContext.js)
  └── REST Client w/ Safe GET Retry & Error Typing (mobile/src/services/createAuthService.js)
           │
           ▼  HTTPS / HTTP JSON + Multipart FormData (Bearer JWT)
Express API Server (backend/src/)
  ├── Middlewares: helmet, cors, JWT verify + revocation + active-user check, role guards
  ├── Services: authService, adminService, studentImportService, teacherService, studentService
  └── Atomic JSON File Managers (withWriteLock + temp-file fsync + atomic rename)
        ├── backend/data/accounts.json
        ├── backend/data/attendance.json
        └── backend/data/revoked-tokens.json
```

### JSON File-Based Storage
Every store (`accountStore`, `attendanceStore`, `tokenRevocationStore`) wraps reads and mutations using `createJsonFileManager` in `backend/src/storage/jsonFileHelper.js`:
1. Writes serialize sequentially per store through an in-memory promise lock (`withWriteLock`) to prevent race conditions under concurrent requests.
2. Each write creates a mode-`0600` temporary file, calls `handle.sync()` to flush buffers to disk, closes the file descriptor, and atomically replaces the target JSON file via `fs.rename()`.
3. Server-generated IDs, bcrypt password hashes, classes, rotating sessions, attendance records, and notifications survive backend restarts cleanly.

---

## Folder Structure

```text
Averra/
├── README.md
├── .gitignore
├── mobile/
│   ├── app.json                                 # Expo configuration & native plugins
│   ├── package.json                             # Mobile app dependencies & scripts
│   ├── assets/                                  # App icons, splash & UI assets
│   ├── scripts/                                 # Expo project utilities
│   ├── src/
│   │   ├── app/                                 # Expo Router screens
│   │   │   ├── _layout.js                       # Root SafeAreaProvider + AuthProvider + Stack
│   │   │   ├── index.js                         # Welcome / role selection + offline restore retry
│   │   │   ├── institution-login.js             # Shared Admin / Teacher login screen
│   │   │   ├── student-login.js                 # Student login screen
│   │   │   ├── change-password.js               # Optional password change (Teacher / Student)
│   │   │   ├── teacher-dashboard.js             # Teacher Dashboard + quick actions
│   │   │   ├── student-dashboard.js             # Student Dashboard + open sessions + stats
│   │   │   ├── admin-portal/                    # Admin routes (dashboard, teachers, students, import, settings)
│   │   │   ├── teacher-portal/                  # Teacher routes (classes, class-details, session, reports, notifications)
│   │   │   └── student-portal/                  # Student routes (classes, class-details, mark-attendance, attendance, notifications)
│   │   ├── components/                          # Shared UI components, layouts, banners, notifications list
│   │   ├── constants/                           # Theme tokens & Admin navigation items
│   │   ├── context/AuthContext.js               # Multi-role session restoration & AppState foreground checks
│   │   ├── hooks/useForegroundRefresh.js        # Background -> foreground active refresh hook
│   │   └── services/                            # API base URL resolver, HTTP client, SecureStore, notifications
│   └── tests/authService.test.mjs               # Mobile client & end-to-end integration tests
└── backend/
    ├── .env.example                             # Backend environment variable template
    ├── package.json                             # Backend dependencies & scripts
    ├── data/                                    # Private runtime JSON files (gitignored)
    ├── src/
    │   ├── app.js                               # Express app setup & payload limits
    │   ├── server.js                            # Store initialization & HTTP server entrypoint
    │   ├── config/env.js                        # Env validation & config loader
    │   ├── middleware/                          # Auth, role authorization, central error handler
    │   ├── models/                              # Account record factories & sanitization
    │   ├── routes/                              # healthRoutes, authRoutes, adminRoutes, teacherRoutes, studentRoutes
    │   ├── scripts/                             # initAdmin.js, seedDemo.js
    │   ├── services/                            # Business logic, import parser/OCR, attendance metrics, demoSeedService
    │   └── storage/                             # accountStore, attendanceStore, tokenRevocationStore, jsonFileHelper
    └── tests/                                   # foundation.test.js, studentImport.test.js, attendanceWorkflow.test.js, demoSeed.test.js
```

---

## Setup & Local Development

### Prerequisites
- **Node.js** (v20+ recommended) & `npm`
- **Expo Go** or **Xcode (iOS Simulator)** / **Android Studio Emulator**
- *(Optional, required only for scanned image-only PDF OCR on the backend)*: Ghostscript (`gs`) and Tesseract (`tesseract` with `eng` traineddata) on `PATH` (for example on macOS: `brew install ghostscript tesseract`)

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` before starting:
- Set `JWT_SECRET` to a strong random string (for example: `openssl rand -hex 64`). **Startup intentionally fails if `JWT_SECRET` is missing or left as the example placeholder.**
- Set your initial Administrator bootstrap values (`INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_ID`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`).
- Never commit `backend/.env` or `backend/data/`.

Initialize the first Admin explicitly (also runs automatically on server start if no Admin exists yet):

```bash
npm run init-admin
```

Start the backend server:

```bash
npm start
# or for hot-reload during development:
npm run dev
```

The backend listens on `http://localhost:4000` (configurable via `PORT`).

### 2. Mobile Application Setup

From the `mobile/` directory:

```bash
cd mobile
npm install
```

Start the Expo Metro bundler:

```bash
npm start
# or open directly on iOS / Android:
npm run ios
npm run android
```

#### Backend URL Resolution on Mobile
In `mobile/src/services/authService.js`, the mobile client resolves the API base URL automatically in this order:
1. `EXPO_PUBLIC_API_URL` environment variable (recommended for physical devices over LAN/tunnel).
2. Expo host IP from `Constants.expoConfig.hostUri` with port `4000` (allows simulators and local LAN Expo Go sessions to reach the local backend automatically).
3. Fallback `http://127.0.0.1:4000`.

To target a specific backend IP from a physical phone:

```bash
EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:4000 npm start
```

---

## Environment Variables (`backend/.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Runtime environment (`development` / `production`). |
| `PORT` | `4000` | Express server listening port. |
| `CORS_ORIGIN` | `*` | Allowed CORS origins. |
| `JWT_SECRET` | *(required)* | Strong signing secret for access tokens (fails closed if placeholder). |
| `JWT_EXPIRES_IN` | `7d` | JWT expiration lifetime. |
| `BCRYPT_SALT_ROUNDS` | `12` | bcrypt cost factor (`10`–`15`). |
| `STORAGE_FILE_PATH` | `./data/accounts.json` | Account JSON store path (must not reside under a `public` folder); `attendance.json` and `revoked-tokens.json` live in the same directory. |
| `INITIAL_ADMIN_NAME` | `""` | Display name for one-time Admin bootstrap. |
| `INITIAL_ADMIN_ID` | `""` | Unique Admin login ID (e.g. `ADM-001`). |
| `INITIAL_ADMIN_EMAIL` | `""` | Admin email used on first bootstrap. |
| `INITIAL_ADMIN_PASSWORD` | `""` | Initial Admin password (hashed immediately on bootstrap). |
| `ENABLE_DEMO_SEED` | `false` | Opt-in flag (`true`/`false`) to seed isolated Teacher/Student demo accounts and sample data on startup. |
| `DEMO_TEACHER_NAME` | `Demo Teacher` | Display name for the seeded Demo Teacher account. |
| `DEMO_TEACHER_ID` | `DEMO-TCH-001` | Unique ID for the seeded Demo Teacher account. |
| `DEMO_TEACHER_EMAIL` | `""` | Email for the seeded Demo Teacher account (`demo.teacher@averra.edu` in demo mode). |
| `DEMO_TEACHER_PASSWORD` | `""` | Password for the seeded Demo Teacher account (bcrypt-hashed before storage). |
| `DEMO_STUDENT_NAME` | `Demo Student` | Display name for the seeded Demo Student account. |
| `DEMO_STUDENT_ID` | `""` | Student ID for the seeded Demo Student account (`stu26a0001` in demo mode). |
| `DEMO_STUDENT_EMAIL` | `""` | Institutional email for the seeded Demo Student (`stu26a0001@averra.edu` in demo mode). |
| `DEMO_STUDENT_PASSWORD` | `""` | Password for the seeded Demo Student account (bcrypt-hashed before storage). |

---

## Authentication & Authorization Flow

1. **Role-Isolated Login:**
   - **Institution Login** (`POST /api/auth/institution/login`) authenticates Admins and Teachers using either role ID or institutional email plus password, verifies `status === 'active'`, and returns a signed JWT (`sub`, `jti`, `role`, `accountId`).
   - **Student Login** (`POST /api/auth/student/login`) restricts login strictly to active Student accounts.
2. **Mobile Token Persistence:** Separate `expo-secure-store` slots persist Admin, Teacher, and Student JWTs securely using `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`.
3. **Middleware Verification:** Every protected API calls `authenticate` + `authorizeRoles(...)`, verifying signature, issuer (`averra-backend`), revocation (`tokenRevocationStore`), and live `active` status from `accounts.json`.
4. **Logout & Password Change:** `POST /api/auth/logout` and `POST /api/auth/change-password` revoke the old token `jti` immediately; changing password issues a fresh JWT and updates the stored mobile session.
5. **Foreground Session Verification:** `AuthContext` listens to React Native `AppState` transitions and re-validates active tokens whenever the app returns from background to foreground.

---

## API Documentation

All protected endpoints require header `Authorization: Bearer <token>`.

### Health & Authentication

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Health check returning service status and timestamp. |
| `POST` | `/api/auth/institution/login` | Public | Authenticate Admin or Teacher by ID/email + password. |
| `POST` | `/api/auth/admin/login` | Public | Admin-only login endpoint. |
| `POST` | `/api/auth/teacher/login` | Public | Teacher-only login endpoint. |
| `POST` | `/api/auth/student/login` | Public | Student-only login endpoint. |
| `GET` | `/api/auth/me` | Any JWT | Return sanitized current authenticated account. |
| `POST` | `/api/auth/change-password` | Any JWT | Update current user's password, revoke old JWT, issue new JWT. |
| `POST` | `/api/auth/logout` | Any JWT | Revoke current JWT `jti`. |

### Admin Endpoints (`/api/admin` — Admin Role Only)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/admin/dashboard` | Overview metrics and 5 most recent managed accounts. |
| `GET` | `/api/admin/settings` | Admin profile, institution policy defaults, and account counts. |
| `PATCH` | `/api/admin/profile` | Update Admin `name` and institutional `email` with duplicate guard. |
| `GET` | `/api/admin/teachers` | Search (`?search=`) and filter (`?status=all\|active\|inactive`) teachers. |
| `POST` | `/api/admin/teachers` | Create Teacher (`name`, `teacherId`, `email`, `password`). |
| `GET` | `/api/admin/teachers/:id` | Fetch Teacher details. |
| `PATCH` | `/api/admin/teachers/:id/activate` | Activate Teacher account. |
| `PATCH` | `/api/admin/teachers/:id/deactivate` | Deactivate Teacher account (blocks login & API access). |
| `POST` | `/api/admin/teachers/:id/reset-password` | Set a temporary Teacher password (`newPassword`). |
| `GET` | `/api/admin/students` | Paginated (`?page=&limit=`), searchable, status-filtered Student list. |
| `POST` | `/api/admin/students` | Create Student from `name`; auto-generates `stuYYaNNNN`, email, and initial password. |
| `GET` | `/api/admin/students/:id` | Fetch Student details. |
| `PATCH` | `/api/admin/students/:id/activate` | Activate Student account. |
| `PATCH` | `/api/admin/students/:id/deactivate` | Deactivate Student account. |
| `POST` | `/api/admin/students/:id/reset-password` | Reset Student password to `<studentId>`. |
| `POST` | `/api/admin/students/import/extract` | Upload multipart `file` (max 10 MB), validate/parse, return preview & issues. |
| `POST` | `/api/admin/students/import/validate` | Revalidate edited/removed preview rows before committing. |
| `POST` | `/api/admin/students/import/commit` | Idempotent bulk student creation (`idempotencyKey`) generating sequential IDs & CSV report ID. |
| `GET` | `/api/admin/students/import/reports/:reportId` | Download ephemeral UTF-8 CSV report with one-time initial credentials. |
| `DELETE` | `/api/admin/students/import/reports/:reportId` | Clear temporary import report from memory. |
| `GET` / `POST` / `PATCH` | `/api/admin/accounts...` | Unified managed account list, creation, status toggle, and password reset helpers. |

### Teacher Endpoints (`/api/teacher` — Teacher Role Only)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/teacher/dashboard` | Teacher profile, class/student/session metrics, active sessions, recent activity, notifications. |
| `GET` | `/api/teacher/classes` | List Teacher's classes (`?status=all\|active\|archived&search=`). |
| `POST` | `/api/teacher/classes` | Create class with `{ subjectName, topic }`. |
| `GET` | `/api/teacher/classes/:classId` | View class overview, institution student attendance percentages, and sessions. |
| `PATCH` | `/api/teacher/classes/:classId` | Edit `subjectName`, `topic`, or `status` (`active` / `archived`). |
| `DELETE` | `/api/teacher/classes/:classId` | Delete class & associated history (requires no active session). |
| `POST` | `/api/teacher/classes/:classId/sessions` | Start live attendance session with configurable `rotationIntervalSeconds` (2–300s). |
| `GET` | `/api/teacher/classes/:classId/reports` | Return class analytics JSON or downloadable CSV (`?format=csv`). |
| `GET` | `/api/teacher/attendance-sessions/:sessionId` | View live/ended session, auto-rotating OTP (if active), and Present/Waiting/Absent rosters. |
| `POST` | `/api/teacher/attendance-sessions/:sessionId/rotate` | Manually rotate active session attendance OTP immediately. |
| `POST` | `/api/teacher/attendance-sessions/:sessionId/end` | End active session and materialize Absent records for unmarked active students. |
| `PATCH` | `/api/teacher/attendance-sessions/:sessionId/records/:studentId` | Correct a student's `present`/`absent` status with required audit `reason`. |
| `GET` | `/api/teacher/notifications` | Fetch Teacher alerts and unread count. |
| `POST` | `/api/teacher/notifications/read` | Mark Teacher notifications as read. |

### Student Endpoints (`/api/student` — Student Role Only)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/student/dashboard` | Student profile, open sessions, overall attendance summary, all institution classes, recent attendance, notifications. |
| `GET` | `/api/student/classes` | List all institution classes automatically visible to the student. |
| `GET` | `/api/student/classes/:classId` | View class instructor, active session state, and student's class attendance history. |
| `GET` | `/api/student/attendance-sessions/active` | List open attendance sessions across institution classes (never leaks active OTP code). |
| `POST` | `/api/student/attendance-sessions/:sessionId/mark` | Submit 6-digit `code` to mark attendance Present (enforces expiry, rotation, duplicate, and ended checks). |
| `GET` | `/api/student/attendance` | Overall percentage, per-class breakdown, and filtered records (`?classId=&status=all\|present\|absent`). |
| `GET` | `/api/student/notifications` | Fetch Student notifications and unread count. |
| `POST` | `/api/student/notifications/read` | Mark Student notifications as read. |

---

## Bulk Student Import & Attendance Calculation Details

### Bulk Student Import Workflow & Supported Formats
- **Supported Extensions:** `.csv`, `.doc`, `.docx`, `.pdf` (10 MB limit via `multer` disk staging in OS temp directory, always deleted inside `finally`).
- **Security Checks:** Rejects empty files, invalid MIME types, `MZ`/`ELF` executables, NUL-byte CSVs, invalid ZIP headers for `.docx`, and invalid `%PDF-` headers for `.pdf`.
- **Extraction Pipeline:**
  - `.csv`: `csv-parse/sync` with BOM stripping, name column header resolution (`Full Name`, `Student Name`, `Name`), and interior blank-row retention.
  - `.docx`: `mammoth` prioritizing HTML `<table>` parsing with plain-text fallback.
  - `.doc`: `word-extractor` with macOS `/usr/bin/textutil` fallback.
  - `.pdf`: `pdf-parse` (`PDFParse.getTable()` + `getText()` with `-- X of Y --` page marker stripping). If selectable text is negligible (`< 4` non-whitespace characters), `gs` renders pages to 200-DPI PNGs and `tesseract` runs English OCR (`pdf-ocr`).

### Attendance Percentage Logic
For any class $C$ with $N$ total attendance sessions created across its lifecycle and a student $S$:
- $\text{Attended} = |\{\text{session} \in C \mid S \text{ has stored status } \texttt{present}\}|$
- $\text{Total} = N$ (counts every session in every available institution class, whether ended or missed)
- $\text{Absent} = N - \text{Attended}$
- $\text{Percentage} = \text{Total} > 0 ? \text{round}((\text{Attended} / \text{Total}) \times 1000) / 10 : \text{null}$

**Example:** If Class `XYZ` has 1 session that the student did not mark (`0/1`, `0%`), and Class `TEST` has 1 session that the student marked Present (`1/1`, `100%`), overall attendance across both institution classes is **`1/2` (`50%`)**.

---

## Testing Instructions

All tests run cleanly against isolated temporary directories (`os.tmpdir()`) and never modify `backend/data/`:

```bash
# Run full backend suite (auth, Admin CRUD, Bulk Import + OCR, Teacher/Student Attendance E2E, Demo Seed & Isolation)
cd backend
npm test

# Run mobile API client & UI integration suite (from mobile/)
cd ../mobile
npm test

# Verify Android and iOS JS bundles compile cleanly
npx expo export --platform ios --platform android
```

---

## Building for Android & iOS (Including Android APK via EAS Build)

`mobile/app.json` is pre-configured with `ios.bundleIdentifier: "edu.averra.app"` and `android.package: "edu.averra.app"` along with the `expo-router`, `expo-splash-screen`, `expo-secure-store`, `expo-sharing`, and `expo-notifications` plugins.

### Production Backend Configuration First
Before building standalone binaries, host the `backend/` Express server on HTTPS (or an accessible LAN/cloud host) with a production `backend/.env`, and configure your production `EXPO_PUBLIC_API_URL` (e.g. `https://api.your-college-domain.edu`).

### 1. Android APK Build Using EAS Build

```bash
npm install -g eas-cli
eas login
eas build:configure
```

To generate an installable **Android APK** (`preview` or internal distribution profile in `eas.json` with `"android": { "buildType": "apk" }`):

```bash
EXPO_PUBLIC_API_URL=https://your-backend-url eas build -p android --profile preview
```

Once the build completes, download the `.apk` directly from the EAS dashboard link printed in your terminal and install it on Android devices.

### 2. Android App Bundle (AAB) & iOS Build

```bash
# Google Play Production AAB
eas build -p android --profile production

# iOS Device / Simulator / App Store Build (requires Apple Developer account for distribution)
eas build -p ios --profile production
```

For local native builds without EAS cloud runners:

```bash
npx expo prebuild --clean
npx expo run:android
npx expo run:ios
```

---

## Known Limitations

- **Scanned PDF OCR Host Dependency:** OCR for image-only scanned PDFs requires Ghostscript (`gs`) and Tesseract (`tesseract`) installed on the backend server host. If unavailable, text-based PDFs, CSV, DOC, and DOCX continue working while image-only PDFs return HTTP `422` (`OCR_UNAVAILABLE_OR_FAILED`).
- **Notifications Scope:** Device notifications use `expo-notifications` local foreground alerts driven by backend state refreshes; remote APNs/FCM background push notifications when the app is terminated are not included in this local JSON-file architecture.
- **Single-Node JSON Storage:** File locks (`withWriteLock`) protect concurrency within a single Node.js backend process; running multiple backend replicas against the same JSON files is not supported.
- **Device Hardware Simulation:** System permission dialogs, OS share sheets (`expo-sharing`), and native document pickers (`expo-document-picker`) require testing on a physical device or booted iOS/Android emulator.
