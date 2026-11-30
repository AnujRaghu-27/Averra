# Averra — Offline Mobile Student Attendance Monitoring & Analysis System

Averra is a standalone, offline-first mobile attendance monitoring and academic analytics application built with **React Native (Expo + Expo Router)** using **AsyncStorage** and **SecureStore** for persistent local on-device storage. Designed for college campus workflows without external databases or backend servers, Averra supports full **Admin**, **Teacher**, and **Student** workflows directly on the device.

---

## Demo Credentials & Admin Authentication

> **Testing Only:** These demo accounts and seeded sample records run inside an isolated local `isDemo` sandbox and must **never** be used for real institutional records. Real institutional accounts with matching IDs or emails are never overwritten by demo seeding.

### Demo Teacher (Teacher / Institution Login)
- **Email:** `demo.teacher@averra.edu`
- **Password:** `Teacher@123`

### Demo Student (Student Login)
- **Student ID:** `stu26a0001`
- **Email:** `stu26a0001@averra.edu`
- **Password:** `Student@123`

### Institution Administrator Access
- Administrators authenticate through the shared **Institution Login** screen using their institutional Administrator ID or email and password; portal access is resolved directly from the stored local account record and active status.
- Only salted iterated SHA-256 password hashes are persisted locally in `@averra/v1/accounts` (plain-text Admin passwords are never stored).
- Existing local Administrator identity initialization runs cleanly without duplicating Admin records, and Administrators can update their profile details (`name`, `email`) or password anytime from **Admin Settings** (which revokes prior session tokens).

On first launch, Averra initializes the local Administrator record along with isolated Demo Teacher & Demo Student accounts and sample demo classes (`Data Structures & Algorithms`, `Operating Systems`, `Computer Networks`) with `1/2` (`50%`) sample attendance.

---

## Key Features by Role

### Admin Role
- **Admin Dashboard (`admin-portal/dashboard`):** Live counts for institutional Teachers, Students, Active Accounts, Inactive Accounts, and recently created accounts (excluding `isDemo` records).
- **Teacher Management (`admin-portal/teachers`, `admin-portal/teacher-details`):** Create Teachers, search by name/ID/email, filter by active/inactive status, view details, activate/deactivate accounts, and reset passwords.
- **Student Management (`admin-portal/students`, `admin-portal/student-details`):** Create Student accounts from Full Name only with automatic sequential Student ID (`stu26a0001`), institutional email (`stu26a0001@averra.edu`), and initial password (`stu26a0001`); search, paginate, toggle status, and reset Student passwords.
- **Bulk Student Import (`admin-portal/import-students`):** Pick `.csv`, `.docx`, text-based `.pdf`, or readable `.doc` files directly on device; preview validation/duplicate counts, edit names inline, remove rows, commit idempotently, and export a temporary CSV credential report via OS share sheet.
- **Admin Settings (`admin-portal/settings`):** View Administrator account details and institution policy defaults, update Admin profile (`name`, `email`), change Admin password (revoking prior session token), and sign out securely.

### Teacher Role
- **Teacher Dashboard (`teacher-dashboard`):** Live metrics (Total Classes, Students, Active Sessions, Total Sessions), live active session cards, quick actions for creating classes and starting attendance, recent session activity, and notification badges.
- **Class Management (`teacher-portal/classes`, `teacher-portal/class-details`):** Create classes (`Subject Name` + `Topic`), filter active/archived classes, edit details, archive/restore, delete inactive classes, view student class percentages, and manage sessions.
- **Live Session Monitor (`teacher-portal/session`):** Display active rotating 6-digit OTP with countdown, manually rotate code, track Present vs. Waiting/Absent rosters, end sessions (marking unmarked active students Absent), and apply audit-logged attendance corrections (Present ↔ Absent with required reason).
- **Attendance Reports (`teacher-portal/reports`):** View class-wise attendance percentages, student breakdown, session breakdown, and share/export RFC-4180 CSV reports.
- **Notifications (`teacher-portal/notifications`):** In-app alert feed with foreground device notification permission controls.

### Student Role
- **Student Dashboard (`student-dashboard`):** Profile summary, open sessions banner, overall attendance percentage and counts, class cards (`attended/total • %`), and recent history.
- **All Institution Classes (`student-portal/classes`, `student-portal/class-details`):** Automatically view all active classes without join codes, inspect instructor details, and check session/attendance history.
- **Live Attendance Marking (`student-portal/mark-attendance`):** Submit the live 6-digit OTP code during an open session with expiry/duplicate/closed-session enforcement.
- **Attendance History (`student-portal/attendance`):** Inspect overall and class-wise percentages, filter by `All` / `Present` / `Absent`, and review Teacher correction audit notes.

---

## Technology Stack & Local Storage Architecture

| Layer | Technologies |
| :--- | :--- |
| **Mobile App** | React Native (`0.88.1`), Expo (`~58.1.0`), Expo Router (`~58.0.33`), JavaScript (ES Modules, no TypeScript) |
| **Local Storage & Sessions** | `@react-native-async-storage/async-storage` (`2.2.0`), `expo-secure-store` |
| **Security & Tokens** | Pure-JS salted iterated SHA-256 password hashing + HMAC-SHA256 local session tokens w/ JTI revocation |
| **Document Parsing** | `fflate` + pure-JS CSV, DOCX XML, text-based PDF, and readable DOC parsers |
| **Device & Native Modules** | `expo-clipboard`, `expo-notifications`, `expo-document-picker`, `expo-file-system`, `expo-sharing`, `expo-symbols` |
| **Testing** | Node.js built-in test runner (`node --test`) against in-memory AsyncStorage |

### AsyncStorage Data Structure
All application state is persisted locally inside AsyncStorage under versioned keys with serialized write locks:
- `@averra/v1/accounts` — Admin, Teacher, and Student records (with salted password hashes) and `counters.students` sequence tracker
- `@averra/v1/attendance` — Classes, rotating OTP sessions, attendance marks/corrections, and in-app notifications
- `@averra/v1/revoked_tokens` — Revoked session JTIs from logouts and password changes
- `@averra/v1/settings` — Bootstrap state & local institution defaults
- `@averra/v1/session_secret` — Per-install local HMAC signing key

### Attendance Percentage Formula
For any class $C$ with $N$ total attendance sessions created across its lifecycle and a student $S$:
- $\text{Attended} = |\{\text{session} \in C \mid S \text{ has status } \texttt{present}\}|$
- $\text{Total} = N$ (counts every session across every visible institution class, whether ended or missed)
- $\text{Absent} = N - \text{Attended}$
- $\text{Percentage} = \text{Total} > 0 ? \text{round}((\text{Attended} / \text{Total}) \times 1000) / 10 : \text{null}$

**Example:** If Class `XYZ` has 1 missed session (`0/1`, `0%`) and Class `TEST` has 1 marked session (`1/1`, `100%`), overall attendance across both classes is **`1/2` (`50%`)**.

---

## Folder Structure

```text
Averra/
├── README.md
├── .gitignore
└── mobile/
    ├── app.json                                 # Expo configuration, branding icons & splash screen
    ├── eas.json                                 # EAS Build profiles (preview APK, development, production)
    ├── package.json                             # Mobile app dependencies & scripts
    ├── assets/                                  # Averra icons, adaptive foreground/background/monochrome, splash
    ├── scripts/                                 # Expo utilities
    ├── src/
    │   ├── app/                                 # Expo Router screens (Welcome, Logins, Admin, Teacher, Student)
    │   ├── components/                          # Shared layouts, banners, DemoCredentialsCard, NotificationsListView
    │   ├── constants/                           # Theme tokens & Admin navigation items
    │   ├── context/AuthContext.js               # Multi-role session restoration & AppState foreground checks
    │   ├── hooks/useForegroundRefresh.js        # Background -> foreground refresh hook
    │   └── services/
    │       ├── authService.js                   # Singleton offline service wired to AsyncStorage
    │       ├── createAuthService.js             # Local service facade preserving ApiError contracts
    │       ├── sessionStorage.js                # SecureStore (native) & AsyncStorage (web) token slots
    │       ├── notificationService.js           # Local foreground notifications helper
    │       └── local/
    │           ├── asyncStorageClient.js        # Serialized AsyncStorage JSON store manager + test adapter
    │           ├── localCrypto.js               # Pure-JS SHA-256 hashing & HMAC-SHA256 local tokens
    │           ├── localModels.js               # Account record factories, sanitization & ApiError
    │           ├── localAccountStore.js         # Accounts & stu26a0001 sequential ID allocator
    │           ├── localAttendanceStore.js      # Classes, rotating OTP sessions, marks, corrections & fixtures
    │           ├── localAttendanceMetrics.js    # Attendance summaries & RFC-4180 CSV exporter
    │           ├── localAuthService.js          # Authentication, token verification, password change & logout
    │           ├── localAdminService.js         # Admin dashboard, settings & Teacher/Student management
    │           ├── localTeacherService.js       # Teacher classes, live sessions, corrections & reports
    │           ├── localStudentService.js       # Student classes, live attendance marking & analytics
    │           ├── localImportParser.js         # On-device CSV, DOCX, text-PDF & readable DOC parser
    │           ├── localImportService.js        # Bulk import validation, commit & CSV credential report
    │           └── localBootstrap.js            # First-launch Admin & isolated Demo sandbox initializer
    └── tests/
        └── authService.test.mjs                 # Offline AsyncStorage E2E & UI integration tests
```

---

## Setup, Testing & APK Build

### Local Development

```bash
cd mobile
npm install
npm start
```

### Verification & Tests

```bash
cd mobile
npm test
npx expo export --platform ios --platform android
```

### Android APK Build via EAS Build
Since Averra runs completely offline with on-device AsyncStorage persistence, no backend URL or server secrets are needed:

```bash
cd mobile
eas build --platform android --profile preview
```

---

## Known Limitations

- **On-Device Single-Device Scope:** Because all accounts, classes, OTP sessions, and attendance records live in the local device's AsyncStorage, Student/Teacher interactions share state on the same device installation rather than syncing across remote phones.
- **Scanned Image-Only PDFs:** Without a remote OCR server (Tesseract/Ghostscript), text-based PDFs, `.docx`, `.csv`, and plain/RTF `.doc` files parse locally, while image-only scanned PDFs return `OCR_UNAVAILABLE_ON_DEVICE` prompting export as text-based PDF, DOCX, or CSV.
- **Notifications Scope:** Device alerts use `expo-notifications` local foreground scheduling; remote APNs/FCM push notifications when terminated are not included.
