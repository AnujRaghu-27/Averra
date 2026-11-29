import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ApiError, createAuthService } from '../src/services/createAuthService.js';

const require = createRequire(import.meta.url);
const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');
const BACKEND_ROOT = path.resolve(MOBILE_ROOT, '..', 'backend');

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'mobile-integration-test-jwt-secret-key-32-chars';

const { createApp } = require(path.join(BACKEND_ROOT, 'src/app'));
const { createAuthMiddleware } = require(path.join(BACKEND_ROOT, 'src/middleware/authMiddleware'));
const {
  ACCOUNT_STATUS,
  ROLES,
  createAdminRecord,
  createStudentRecord,
  createTeacherRecord,
} = require(path.join(BACKEND_ROOT, 'src/models/accountModel'));
const { createAdminRouter } = require(path.join(BACKEND_ROOT, 'src/routes/adminRoutes'));
const { createAuthRouter } = require(path.join(BACKEND_ROOT, 'src/routes/authRoutes'));
const { createStudentRouter } = require(path.join(BACKEND_ROOT, 'src/routes/studentRoutes'));
const { createTeacherRouter } = require(path.join(BACKEND_ROOT, 'src/routes/teacherRoutes'));
const { ensureInitialAdmin } = require(path.join(BACKEND_ROOT, 'src/services/adminBootstrapService'));
const { createAdminService } = require(path.join(BACKEND_ROOT, 'src/services/adminService'));
const { createAuthService: createBackendAuthService } = require(path.join(BACKEND_ROOT, 'src/services/authService'));
const { createStudentImportService } = require(path.join(BACKEND_ROOT, 'src/services/studentImportService'));
const { createStudentService } = require(path.join(BACKEND_ROOT, 'src/services/studentService'));
const { createTeacherService } = require(path.join(BACKEND_ROOT, 'src/services/teacherService'));
const { hashPassword } = require(path.join(BACKEND_ROOT, 'src/services/passwordService'));
const { createAccountStore } = require(path.join(BACKEND_ROOT, 'src/storage/accountStore'));
const { createAttendanceStore } = require(path.join(BACKEND_ROOT, 'src/storage/attendanceStore'));
const { createTokenRevocationStore } = require(path.join(BACKEND_ROOT, 'src/storage/tokenRevocationStore'));

async function createIsolatedTestServer() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'averra-e2e-'));
  const accountsFile = path.join(tmpDir, 'accounts.json');
  const attendanceFile = path.join(tmpDir, 'attendance.json');
  const revocationFile = path.join(tmpDir, 'revoked-tokens.json');

  const store = createAccountStore(accountsFile);
  const attStore = createAttendanceStore(attendanceFile);
  const revocationStore = createTokenRevocationStore(revocationFile);
  await store.init();
  await attStore.init();

  await ensureInitialAdmin({
    store,
    adminConfig: {
      name: 'Averra Admin',
      adminId: 'ADM-001',
      email: 'admin@averra.edu',
      password: 'AdminPassword#2026',
    },
  });

  await store.createAccount(
    ROLES.ADMIN,
    createAdminRecord({
      name: 'Inactive Admin',
      adminId: 'ADM-002',
      email: 'inactive.admin@averra.edu',
      passwordHash: await hashPassword('InactiveAdmin#2026', 10),
      status: ACCOUNT_STATUS.INACTIVE,
    })
  );

  await store.createAccount(
    ROLES.TEACHER,
    createTeacherRecord({
      name: 'Dr. Elena Rostova',
      teacherId: 'TCH-101',
      email: 'elena.rostova@averra.edu',
      passwordHash: await hashPassword('InitialTemp#101', 10),
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: true,
    })
  );

  await store.createAccount(
    ROLES.TEACHER,
    createTeacherRecord({
      name: 'Inactive Teacher',
      teacherId: 'TCH-102',
      email: 'inactive.teacher@averra.edu',
      passwordHash: await hashPassword('InactivePass#102', 10),
      status: ACCOUNT_STATUS.INACTIVE,
      mustChangePassword: true,
    })
  );

  await store.createAccount(
    ROLES.STUDENT,
    createStudentRecord({
      name: 'Aarav Patel',
      studentId: 'STU-201',
      email: 'aarav.patel@averra.edu',
      passwordHash: await hashPassword('StudentPass#201', 10),
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: false,
    })
  );

  await store.createAccount(
    ROLES.STUDENT,
    createStudentRecord({
      name: 'Inactive Student',
      studentId: 'STU-INACTIVE-099',
      email: 'inactive.student@averra.edu',
      passwordHash: await hashPassword('InactiveStudent#099', 10),
      status: ACCOUNT_STATUS.INACTIVE,
      mustChangePassword: true,
    })
  );

  const backendAuthService = createBackendAuthService({ store, revocationStore });
  const backendAdminService = createAdminService({ store });
  const backendImportService = createStudentImportService({ store });
  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const authRouter = createAuthRouter({
    service: backendAuthService,
    authGuard: authMiddleware.authenticate,
  });
  const adminRouter = createAdminRouter({
    service: backendAdminService,
    importService: backendImportService,
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
  });
  const studentRouter = createStudentRouter({
    service: createStudentService({ accounts: store, attendance: attStore }),
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
  });
  const teacherRouter = createTeacherRouter({
    service: createTeacherService({ accounts: store, attendance: attStore }),
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
  });

  const app = createApp({
    customAuthRouter: authRouter,
    customAdminRouter: adminRouter,
    customStudentRouter: studentRouter,
    customTeacherRouter: teacherRouter,
    configureRoutes: (expressApp) => {
      expressApp.get(
        '/api/student/protected',
        authMiddleware.authenticate,
        authMiddleware.authorizeRoles(ROLES.STUDENT),
        (_req, res) => res.status(200).json({ ok: true })
      );
    },
  });

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    cleanup: async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}

test('Shared Institution Login supports Admin and Teacher role-based auth while isolating Student flow', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    // 12 & 14. Old Admin Login route removed and Welcome Screen exposes no Admin Login option
    await assert.rejects(() => fs.access(path.join(MOBILE_ROOT, 'src/app/admin-portal/login.js')));
    await assert.rejects(() => fs.access(path.join(MOBILE_ROOT, 'src/app/teacher-login.js')));

    const welcomeSrc = await fs.readFile(path.join(MOBILE_ROOT, 'src/app/index.js'), 'utf8');
    assert.equal(welcomeSrc.includes('Admin Login'), false);
    assert.equal(welcomeSrc.includes('/admin-portal/login'), false);
    assert.equal(welcomeSrc.includes('/institution-login'), true);

    const institutionLoginSrc = await fs.readFile(path.join(MOBILE_ROOT, 'src/app/institution-login.js'), 'utf8');
    assert.equal(institutionLoginSrc.includes('Institution Login'), true);

    // 1 & 3. Valid Admin credentials through Institution Login -> role=admin, no password change required
    const adminById = await mobileAuth.loginInstitution({
      identifier: 'adm-001',
      password: 'AdminPassword#2026',
    });
    assert.equal(adminById.user.role, ROLES.ADMIN);
    assert.equal(adminById.requiresPasswordChange, false);
    assert.equal('passwordHash' in adminById.user, false);

    const adminByEmail = await mobileAuth.loginInstitution({
      identifier: 'admin@averra.edu',
      password: 'AdminPassword#2026',
    });
    assert.equal(adminByEmail.user.role, ROLES.ADMIN);
    assert.equal(adminByEmail.requiresPasswordChange, false);

    // 9. Admin can access authorized Admin functionality
    const adminDash = await mobileAuth.fetchAdminDashboard(adminById.token);
    assert.equal(adminDash.admin.adminId, 'ADM-001');
    assert.equal(adminDash.summary.teachers, 2);

    const accountsListRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      headers: { Authorization: `Bearer ${adminById.token}` },
    });
    assert.equal(accountsListRes.status, 200);

    // 2 & 5. First-time Teacher credentials through Institution Login -> goes directly to Teacher Dashboard (requiresPasswordChange=false)
    const firstTeacherLogin = await mobileAuth.loginInstitution({
      identifier: 'tch-101',
      password: 'InitialTemp#101',
    });
    assert.equal(firstTeacherLogin.user.role, ROLES.TEACHER);
    assert.equal(firstTeacherLogin.requiresPasswordChange, false);

    const initialTeacherDash = await mobileAuth.fetchTeacherDashboard(firstTeacherLogin.token);
    assert.equal(initialTeacherDash.teacher.teacherId, 'TCH-101');

    // Initial password continues working for subsequent logins until changed
    const repeatInitialTeacherLogin = await mobileAuth.loginInstitution({
      identifier: 'elena.rostova@averra.edu',
      password: 'InitialTemp#101',
    });
    assert.equal(repeatInitialTeacherLogin.user.teacherId, 'TCH-101');

    // Teacher can optionally change password anytime -> subsequent login works with updated password
    const changed = await mobileAuth.changePassword({
      token: repeatInitialTeacherLogin.token,
      currentPassword: 'InitialTemp#101',
      newPassword: 'TeacherUpdated#2026',
    });
    assert.equal(changed.user.mustChangePassword, false);

    // 4. Returning Teacher through Institution Login -> goes directly to Teacher Dashboard
    const teacherByEmail = await mobileAuth.loginInstitution({
      identifier: 'elena.rostova@averra.edu',
      password: 'TeacherUpdated#2026',
    });
    assert.equal(teacherByEmail.user.role, ROLES.TEACHER);
    assert.equal(teacherByEmail.requiresPasswordChange, false);

    const teacherDash = await mobileAuth.fetchTeacherDashboard(teacherByEmail.token);
    assert.equal(teacherDash.teacher.teacherId, 'TCH-101');

    // 6. Inactive Admin and Inactive Teacher accounts are rejected
    await assert.rejects(
      () =>
        mobileAuth.loginInstitution({
          identifier: 'inactive.admin@averra.edu',
          password: 'InactiveAdmin#2026',
        }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
    );

    await assert.rejects(
      () =>
        mobileAuth.loginInstitution({
          identifier: 'TCH-102',
          password: 'InactivePass#102',
        }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
    );

    // 7 & 8. Teacher cannot access Admin Dashboard or Admin-only APIs
    const adminEndpoints = [
      { method: 'GET', path: '/api/admin/dashboard' },
      { method: 'GET', path: '/api/admin/accounts' },
      {
        method: 'POST',
        path: '/api/admin/accounts',
        body: {
          role: 'teacher',
          name: 'Unauthorized',
          roleId: 'TCH-999',
          email: 'unauth@averra.edu',
          password: 'Password#123',
        },
      },
      {
        method: 'PATCH',
        path: `/api/admin/accounts/${teacherByEmail.user.id}/status`,
        body: { status: 'inactive' },
      },
      {
        method: 'POST',
        path: `/api/admin/accounts/${teacherByEmail.user.id}/reset-password`,
        body: { newPassword: 'Password#456' },
      },
    ];

    for (const ep of adminEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: `Bearer ${teacherByEmail.token}`,
          ...(ep.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.equal(res.status, 403, `Teacher must be rejected on ${ep.method} ${ep.path}`);
    }

    // 13. Student Login remains separate and functional; Students cannot log in via Institution Login
    await assert.rejects(
      () =>
        mobileAuth.loginInstitution({
          identifier: 'aarav.patel@averra.edu',
          password: 'StudentPass#201',
        }),
      (err) => err instanceof ApiError && err.status === 401
    );

    const studentLoginRes = await fetch(`${baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'STU-201',
        password: 'StudentPass#201',
      }),
    });
    assert.equal(studentLoginRes.status, 200);
    const studentLogin = await studentLoginRes.json();
    assert.equal(studentLogin.user.role, ROLES.STUDENT);

    // 10 & 11. Admin logout and Teacher logout revoke their tokens
    await mobileAuth.logout(adminById.token);
    await assert.rejects(
      () => mobileAuth.fetchAdminDashboard(adminById.token),
      (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
    );

    await mobileAuth.logout(teacherByEmail.token);
    await assert.rejects(
      () => mobileAuth.fetchTeacherDashboard(teacherByEmail.token),
      (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
    );
  } finally {
    await cleanup();
  }
});

test('Stage 2 mobile Student authentication supports loginStudent, fetchStudentDashboard, mandatory password change, session restore, and isolation', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    // 1. Admin creates a new auto-generated Student (stu26a0001@averra.edu / stu26a0001)
    const adminLogin = await mobileAuth.loginInstitution({
      identifier: 'ADM-001',
      password: 'AdminPassword#2026',
    });
    const createStudentRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Diya Sharma', year: '26', series: 'a' }),
    });
    assert.equal(createStudentRes.status, 201);
    const createdStudent = await createStudentRes.json();
    assert.equal(createdStudent.account.studentId, 'stu26a0001');
    assert.equal(createdStudent.account.email, 'stu26a0001@averra.edu');
    assert.equal(createdStudent.initialPassword, 'stu26a0001');

    // 2. First-time Student logs in via mobileAuth.loginStudent using ID and initial password
    const firstLogin = await mobileAuth.loginStudent({
      identifier: 'stu26a0001',
      password: 'stu26a0001',
    });
    assert.equal(firstLogin.user.role, ROLES.STUDENT);
    assert.equal(firstLogin.requiresPasswordChange, false);
    assert.equal('passwordHash' in firstLogin.user, false);

    // 3. Before changing password, Student immediately accesses fetchStudentDashboard and restores session
    const initialStudentDash = await mobileAuth.fetchStudentDashboard(firstLogin.token);
    assert.equal(initialStudentDash.student.studentId, 'stu26a0001');

    const firstRestore = await mobileAuth.fetchCurrentUser(firstLogin.token);
    assert.equal(firstRestore.user.role, ROLES.STUDENT);

    // Initial password continues working until Student decides to change it
    const repeatInitialLogin = await mobileAuth.loginStudent({
      identifier: 'stu26a0001@averra.edu',
      password: 'stu26a0001',
    });
    assert.equal(repeatInitialLogin.requiresPasswordChange, false);

    // 4. Student optionally changes password -> old token revoked, new token accesses Student Dashboard
    const changed = await mobileAuth.changePassword({
      token: repeatInitialLogin.token,
      currentPassword: 'stu26a0001',
      newPassword: 'DiyaSecurePass#2026',
    });
    assert.equal(changed.user.mustChangePassword, false);

    await assert.rejects(
      () => mobileAuth.fetchCurrentUser(repeatInitialLogin.token),
      (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
    );

    const studentDash = await mobileAuth.fetchStudentDashboard(changed.token);
    assert.equal(studentDash.student.studentId, 'stu26a0001');

    // 5. Subsequent login via institutional email works directly with requiresPasswordChange=false
    const emailLogin = await mobileAuth.loginStudent({
      identifier: 'stu26a0001@averra.edu',
      password: 'DiyaSecurePass#2026',
    });
    assert.equal(emailLogin.requiresPasswordChange, false);

    // 6. Session restore + error cases (incorrect password, non-existent, inactive, expired/invalid token)
    const restoredAfterReopen = await mobileAuth.fetchCurrentUser(emailLogin.token);
    assert.equal(restoredAfterReopen.user.studentId, 'stu26a0001');
    assert.equal(restoredAfterReopen.user.mustChangePassword, false);

    await assert.rejects(
      () => mobileAuth.loginStudent({ identifier: 'stu26a0001', password: 'WrongPassword' }),
      (err) => err instanceof ApiError && err.status === 401
    );

    await assert.rejects(
      () => mobileAuth.loginStudent({ identifier: 'stu26a9998', password: 'stu26a9998' }),
      (err) => err instanceof ApiError && err.status === 401
    );

    await assert.rejects(
      () => mobileAuth.loginStudent({ identifier: 'STU-INACTIVE-099', password: 'InactiveStudent#099' }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
    );

    await assert.rejects(
      () => mobileAuth.fetchStudentDashboard('invalid.jwt.token'),
      (err) => err instanceof ApiError && err.status === 401 && err.code === 'INVALID_TOKEN'
    );

    // 7. Cross-role isolation: Admin/Teacher cannot use loginStudent or fetchStudentDashboard; Student cannot access Admin/Teacher APIs
    await assert.rejects(
      () => mobileAuth.loginStudent({ identifier: 'ADM-001', password: 'AdminPassword#2026' }),
      (err) => err instanceof ApiError && err.status === 401
    );
    await assert.rejects(
      () => mobileAuth.fetchStudentDashboard(adminLogin.token),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => mobileAuth.fetchAdminDashboard(emailLogin.token),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => mobileAuth.fetchTeacherDashboard(emailLogin.token),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN'
    );

    // 8. Logout revokes Student token and blocks subsequent dashboard access
    await mobileAuth.logout(emailLogin.token);
    await assert.rejects(
      () => mobileAuth.fetchStudentDashboard(emailLogin.token),
      (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
    );

    // 9. Network failure returns NETWORK_ERROR cleanly
    const offlineAuth = createAuthService({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 800 });
    await assert.rejects(
      () => offlineAuth.loginStudent({ identifier: 'stu26a0001', password: 'DiyaSecurePass#2026' }),
      (err) => err instanceof ApiError && err.isNetworkError === true && err.code === 'NETWORK_ERROR'
    );
    await assert.rejects(
      () => offlineAuth.fetchStudentDashboard(emailLogin.token),
      (err) => err instanceof ApiError && err.isNetworkError === true && err.code === 'NETWORK_ERROR'
    );
  } finally {
    await cleanup();
  }
});

test('Stage 3 & optional password change UI wire direct Dashboard entry and optional Change Password', async () => {
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const [
    welcomeSource,
    institutionLoginSource,
    studentLoginSource,
    teacherDashboardSource,
    studentDashboardSource,
    changePasswordSource,
  ] = await Promise.all([
    fs.readFile(path.join(projectRoot, 'src/app/index.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/institution-login.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/student-login.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/teacher-dashboard.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/student-dashboard.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/change-password.js'), 'utf8'),
  ]);

  // Welcome screen connects Continue as Student -> /student-login without breaking Teacher flow
  assert.match(welcomeSource, /title="Continue as Student"/);
  assert.match(welcomeSource, /onPress=\{\(\)\s*=>\s*router\.push\('\/student-login'\)\}/);
  assert.match(welcomeSource, /onPress=\{\(\)\s*=>\s*router\.push\('\/institution-login'\)\}/);

  // Login screens route directly to Teacher / Student Dashboards without forcing /change-password
  assert.match(institutionLoginSource, /router\.replace\('\/teacher-dashboard'\)/);
  assert.doesNotMatch(institutionLoginSource, /router\.replace\('\/change-password'\)/);

  assert.match(studentLoginSource, /signInStudent\(/);
  assert.match(studentLoginSource, /router\.replace\('\/student-dashboard'\)/);
  assert.doesNotMatch(studentLoginSource, /router\.replace\('\/change-password'\)/);
  assert.match(studentLoginSource, /Forgot Password\?/);
  assert.match(studentLoginSource, /adminSession/);
  assert.match(studentLoginSource, /<Redirect href="\/admin-portal\/dashboard" \/>/);
  assert.match(studentLoginSource, /<Redirect href="\/teacher-dashboard" \/>/);
  assert.doesNotMatch(studentLoginSource, /\b(Sign Up|Create Account|Register)\b/i);

  // Dashboards allow immediate entry without password-change blocks and expose optional Change Password button
  assert.doesNotMatch(teacherDashboardSource, /<Redirect href="\/change-password" \/>/);
  assert.match(teacherDashboardSource, /router\.push\('\/change-password'\)/);

  assert.match(studentDashboardSource, /verifyStudentAccess\(/);
  assert.match(studentDashboardSource, /signOutStudent\(/);
  assert.doesNotMatch(studentDashboardSource, /<Redirect href="\/change-password" \/>/);
  assert.match(studentDashboardSource, /router\.push\('\/change-password'\)/);
  assert.match(studentDashboardSource, /attendanceSummary/);
  assert.match(studentDashboardSource, /classes/);
  assert.match(studentDashboardSource, /recentAttendance/);
  assert.match(studentDashboardSource, /No attendance summary yet/);
  assert.match(studentDashboardSource, /No classes available yet/);
  assert.match(studentDashboardSource, /No recent attendance records/);
  assert.doesNotMatch(studentDashboardSource, />\s*\d+\s*%</);

  // Change Password screen allows optional access and returns to the user's dashboard
  assert.doesNotMatch(changePasswordSource, /if \(!activeSession\.requiresPasswordChange\)/);
  assert.match(changePasswordSource, /completePasswordChange\(/);
  assert.match(changePasswordSource, /router\.replace\(nextRoute\)/);
});

test('Admin Dashboard Overview API, dynamic stat updates, and section navigation screens work end-to-end', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    const adminLogin = await mobileAuth.loginInstitution({
      identifier: 'ADM-001',
      password: 'AdminPassword#2026',
    });
    const initialDash = await mobileAuth.fetchAdminDashboard(adminLogin.token);
    assert.equal(initialDash.overview.totalTeachers, 2);
    assert.equal(initialDash.overview.totalStudents, 2);
    assert.equal(initialDash.overview.activeAccounts, 2);
    assert.equal(initialDash.overview.inactiveAccounts, 2);
    assert.equal(initialDash.overview.recentAccounts.length, 4);

    // Creating a new student updates overview counts dynamically
    const createRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Priya Nair', year: '26', series: 'a' }),
    });
    assert.equal(createRes.status, 201);

    const updatedDash = await mobileAuth.fetchAdminDashboard(adminLogin.token);
    assert.equal(updatedDash.overview.totalStudents, 3);
    assert.equal(updatedDash.overview.activeAccounts, 3);
    assert.equal(updatedDash.overview.inactiveAccounts, 2);
    assert.equal(updatedDash.overview.recentAccounts[0].name, 'Priya Nair');
  } finally {
    await cleanup();
  }

  // Verify Admin Dashboard UI, section routes, guards, and absence of fake stats
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const [
    adminNavSource,
    subpageLayoutSource,
    adminDashSource,
    teachersRouteSource,
    studentsRouteSource,
    importRouteSource,
    settingsRouteSource,
  ] = await Promise.all([
    fs.readFile(path.join(projectRoot, 'src/constants/adminNavigation.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/components/AdminSubpageLayout.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/dashboard.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/teachers.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/students.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/import-students.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/settings.js'), 'utf8'),
  ]);

  assert.match(adminNavSource, /\/admin-portal\/dashboard/);
  assert.match(adminNavSource, /\/admin-portal\/teachers/);
  assert.match(adminNavSource, /\/admin-portal\/students/);
  assert.match(adminNavSource, /\/admin-portal\/import-students/);
  assert.match(adminNavSource, /\/admin-portal\/settings/);

  assert.match(subpageLayoutSource, /redirectHref:\s*'\/teacher-dashboard'/);
  assert.match(subpageLayoutSource, /redirectHref:\s*'\/student-dashboard'/);
  assert.match(subpageLayoutSource, /redirectHref:\s*'\/'/);

  assert.match(adminDashSource, /verifyAdminAccess\(/);
  assert.match(adminDashSource, /signOutAdmin\(/);
  assert.match(adminDashSource, /Total Teachers/);
  assert.match(adminDashSource, /Total Students/);
  assert.match(adminDashSource, /Active Accounts/);
  assert.match(adminDashSource, /Inactive Accounts/);
  assert.match(adminDashSource, /Recently Created Accounts/);
  assert.match(adminDashSource, /No accounts created yet/);
  assert.match(adminDashSource, /ADMIN_SECTIONS/);

  assert.match(teachersRouteSource, /activeSectionKey="teachers"/);
  assert.match(studentsRouteSource, /activeSectionKey="students"/);
  assert.match(importRouteSource, /activeSectionKey="import-students"/);
  assert.match(settingsRouteSource, /activeSectionKey="settings"/);
});

test('Admin Teacher Management mobile client and UI screens integrate create, search/filter, details, status toggle, and password reset', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    const adminLogin = await mobileAuth.loginInstitution({
      identifier: 'ADM-001',
      password: 'AdminPassword#2026',
    });

    // 1. Mobile client creates Teacher and retrieves list + filtered list
    const created = await mobileAuth.createAdminTeacher(adminLogin.token, {
      name: 'Prof. Nikhil Sen',
      teacherId: 'TCH-401',
      email: 'nikhil@averra.edu',
      password: 'NikhilInit#401',
    });
    assert.equal(created.teacher.teacherId, 'TCH-401');
    assert.equal(created.teacher.status, ACCOUNT_STATUS.ACTIVE);

    const listAll = await mobileAuth.fetchAdminTeachers(adminLogin.token);
    assert.equal(listAll.summary.total, 3);
    assert.equal(listAll.summary.active, 2);
    assert.equal(listAll.summary.inactive, 1);

    const filtered = await mobileAuth.fetchAdminTeachers(adminLogin.token, {
      search: 'TCH-401',
      status: 'active',
    });
    assert.equal(filtered.teachers.length, 1);
    assert.equal(filtered.teachers[0].email, 'nikhil@averra.edu');

    // 2. Details, deactivate -> blocked login, activate -> allowed login, reset password -> login works
    const details = await mobileAuth.fetchAdminTeacherDetails(
      adminLogin.token,
      created.teacher.id
    );
    assert.equal(details.teacher.teacherId, 'TCH-401');

    const deactivated = await mobileAuth.deactivateAdminTeacher(
      adminLogin.token,
      created.teacher.id
    );
    assert.equal(deactivated.teacher.status, ACCOUNT_STATUS.INACTIVE);

    await assert.rejects(
      () =>
        mobileAuth.loginInstitution({
          identifier: 'TCH-401',
          password: 'NikhilInit#401',
        }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
    );

    await mobileAuth.activateAdminTeacher(adminLogin.token, created.teacher.id);
    await mobileAuth.resetAdminTeacherPassword(adminLogin.token, created.teacher.id, {
      newPassword: 'NikhilReset#402',
    });

    const relogin = await mobileAuth.loginInstitution({
      identifier: 'nikhil@averra.edu',
      password: 'NikhilReset#402',
    });
    assert.equal(relogin.user.teacherId, 'TCH-401');
  } finally {
    await cleanup();
  }

  // 3. Verify Teacher Management UI & Details screen wiring and Admin guards
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const [teachersSource, teacherDetailsSource, subpageLayoutSource] = await Promise.all([
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/teachers.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/teacher-details.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/components/AdminSubpageLayout.js'), 'utf8'),
  ]);

  assert.match(subpageLayoutSource, /redirectHref:\s*'\/teacher-dashboard'/);
  assert.match(subpageLayoutSource, /redirectHref:\s*'\/student-dashboard'/);
  assert.match(subpageLayoutSource, /redirectHref:\s*'\/'/);

  assert.match(teachersSource, /useAdminPortalGuard\(/);
  assert.match(teachersSource, /fetchAdminTeachers\(/);
  assert.match(teachersSource, /createAdminTeacher\(/);
  assert.match(teachersSource, /Create Teacher/);
  assert.match(teachersSource, /Teacher Account Created/);
  assert.match(teachersSource, /\/admin-portal\/teacher-details/);

  assert.match(teacherDetailsSource, /useAdminPortalGuard\(/);
  assert.match(teacherDetailsSource, /fetchAdminTeacherDetails\(/);
  assert.match(teacherDetailsSource, /activateAdminTeacher\(/);
  assert.match(teacherDetailsSource, /deactivateAdminTeacher\(/);
  assert.match(teacherDetailsSource, /resetAdminTeacherPassword\(/);
  assert.match(teacherDetailsSource, /Alert\.alert\(/);
  assert.match(teacherDetailsSource, /Password Reset Complete/);
});

test('Admin Student Management mobile client and UI screens integrate auto-ID create, pagination, search/filter, details, status toggle, and auto password reset', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    const adminLogin = await mobileAuth.loginInstitution({
      identifier: 'ADM-001',
      password: 'AdminPassword#2026',
    });

    // 1. Mobile client creates Student with ONLY Full Name -> auto ID + matching @averra.edu email + initialPassword
    const created = await mobileAuth.createAdminStudent(adminLogin.token, {
      name: 'Siddharth Joshi',
    });
    assert.match(created.student.studentId, /^stu\d{2}a0001$/);
    assert.equal(created.student.email, `${created.student.studentId}@averra.edu`);
    assert.equal(created.initialPassword, created.student.studentId);
    assert.equal(created.student.status, ACCOUNT_STATUS.ACTIVE);

    // 2. Paginated list, read-only nextPreview, & search/filter
    const listAll = await mobileAuth.fetchAdminStudents(adminLogin.token, {
      page: 1,
      limit: 10,
    });
    assert.equal(listAll.summary.total, 3);
    assert.equal(listAll.summary.active, 2);
    assert.equal(listAll.summary.inactive, 1);
    assert.match(listAll.nextPreview.studentId, /^stu\d{2}a0002$/);
    assert.equal(listAll.nextPreview.email, `${listAll.nextPreview.studentId}@averra.edu`);
    assert.equal(listAll.nextPreview.initialPassword, listAll.nextPreview.studentId);

    const filtered = await mobileAuth.fetchAdminStudents(adminLogin.token, {
      search: 'siddharth',
      status: 'active',
    });
    assert.equal(filtered.students.length, 1);
    assert.equal(filtered.students[0].studentId, created.student.studentId);

    // 3. Details, deactivate -> blocked Student login, activate -> auto password reset -> Student login works
    const details = await mobileAuth.fetchAdminStudentDetails(
      adminLogin.token,
      created.student.id
    );
    assert.equal(details.student.studentId, created.student.studentId);

    const deactivated = await mobileAuth.deactivateAdminStudent(
      adminLogin.token,
      created.student.id
    );
    assert.equal(deactivated.student.status, ACCOUNT_STATUS.INACTIVE);

    await assert.rejects(
      () =>
        mobileAuth.loginStudent({
          identifier: created.student.studentId,
          password: created.initialPassword,
        }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
    );

    await mobileAuth.activateAdminStudent(adminLogin.token, created.student.id);
    const resetRes = await mobileAuth.resetAdminStudentPassword(
      adminLogin.token,
      created.student.id
    );
    assert.equal(resetRes.initialPassword, created.student.studentId);

    const relogin = await mobileAuth.loginStudent({
      identifier: created.student.email,
      password: resetRes.initialPassword,
    });
    assert.equal(relogin.user.studentId, created.student.studentId);
    assert.equal(relogin.requiresPasswordChange, false);
  } finally {
    await cleanup();
  }

  // 4. Verify Student Management UI (read-only Student ID/Email/Password fields) & Student Details UI wiring
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const [studentsSource, studentDetailsSource] = await Promise.all([
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/students.js'), 'utf8'),
    fs.readFile(path.join(projectRoot, 'src/app/admin-portal/student-details.js'), 'utf8'),
  ]);

  assert.match(studentsSource, /useAdminPortalGuard\(/);
  assert.match(studentsSource, /fetchAdminStudents\(/);
  assert.match(studentsSource, /createAdminStudent\(/);
  assert.match(studentsSource, /nextPreview/);
  assert.match(studentsSource, /editable=\{false\}/);
  assert.match(studentsSource, /Institutional Email \(Read-Only\)/);
  assert.match(studentsSource, /FlatList/);
  assert.match(studentsSource, /Create Student/);
  assert.match(studentsSource, /Student Account Created/);
  assert.match(studentsSource, /\/admin-portal\/student-details/);

  assert.match(studentDetailsSource, /useAdminPortalGuard\(/);
  assert.match(studentDetailsSource, /fetchAdminStudentDetails\(/);
  assert.match(studentDetailsSource, /activateAdminStudent\(/);
  assert.match(studentDetailsSource, /deactivateAdminStudent\(/);
  assert.match(studentDetailsSource, /resetAdminStudentPassword\(/);
  assert.match(studentDetailsSource, /Alert\.alert\(/);
  assert.match(studentDetailsSource, /Password Reset Complete/);
});

test('Bulk Student Import mobile client and UI screen execute extract, edit/revalidate, commit, report CSV download, and cleanup', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    const adminLogin = await mobileAuth.loginInstitution({
      identifier: 'ADM-001',
      password: 'AdminPassword#2026',
    });

    // 1. Upload CSV via createAuthService.extractBulkStudentImport
    const csvContent = 'Full Name\nAarav Nair\n \nAarav Nair\nDiya Verma\n';
    const extracted = await mobileAuth.extractBulkStudentImport(adminLogin.token, {
      name: 'class-list.csv',
      mimeType: 'text/csv',
      blob: new Blob([csvContent], { type: 'text/csv' }),
    });
    assert.equal(extracted.fileType, 'CSV');
    assert.equal(extracted.summary.validCount, 2);
    assert.equal(extracted.summary.invalidCount, 1);
    assert.equal(extracted.summary.duplicateCount, 1);

    // 2. Correct empty name and remove duplicate, then revalidate
    const corrected = extracted.records.map((rec) => {
      if (rec.rowNumber === 3) {
        return { ...rec, name: 'Karan Mehta', selected: true };
      }
      if (rec.rowNumber === 4) {
        return { ...rec, removed: true, selected: false };
      }
      return rec;
    });
    const revalidated = await mobileAuth.validateBulkStudentImport(adminLogin.token, {
      records: corrected,
    });
    assert.equal(revalidated.summary.validCount, 3);
    assert.equal(revalidated.summary.invalidCount, 0);

    // 3. Commit valid accounts and verify student login + CSV report download + cleanup
    const committed = await mobileAuth.commitBulkStudentImport(adminLogin.token, {
      records: revalidated.records,
      idempotencyKey: 'mobile-e2e-batch-1',
    });
    assert.equal(committed.summary.importedCount, 3);
    assert.equal(committed.successful.length, 3);

    const createdStudent = committed.successful[0];
    const stuLogin = await mobileAuth.loginStudent({
      identifier: createdStudent.studentId,
      password: createdStudent.initialPassword,
    });
    assert.equal(stuLogin.user.role, ROLES.STUDENT);

    const report = await mobileAuth.downloadBulkImportReport(
      adminLogin.token,
      committed.reportId
    );
    assert.match(report.fileName, /\.csv$/);
    assert.match(report.text, new RegExp(createdStudent.studentId));
    assert.match(report.text, new RegExp(createdStudent.initialPassword));

    await mobileAuth.clearBulkImportReport(adminLogin.token, committed.reportId);
    await assert.rejects(
      () => mobileAuth.downloadBulkImportReport(adminLogin.token, committed.reportId),
      (err) => err instanceof ApiError && err.status === 404
    );
  } finally {
    await cleanup();
  }

  // 4. Verify Bulk Student Import screen UI wiring and Admin route guard
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const importScreenSource = await fs.readFile(
    path.join(projectRoot, 'src/app/admin-portal/import-students.js'),
    'utf8'
  );
  assert.match(importScreenSource, /useAdminPortalGuard\(/);
  assert.match(importScreenSource, /DocumentPicker\.getDocumentAsync\(/);
  assert.match(importScreenSource, /extractBulkStudentImport\(/);
  assert.match(importScreenSource, /validateBulkStudentImport\(/);
  assert.match(importScreenSource, /commitBulkStudentImport\(/);
  assert.match(importScreenSource, /downloadBulkImportReport\(/);
  assert.match(importScreenSource, /clearBulkImportReport\(/);
  assert.match(importScreenSource, /Sharing\.shareAsync\(/);
});

test('Complete Averra mobile client handles Admin Settings, Teacher/Student attendance flow, network retries, and complete UI screens', async () => {
  const { baseUrl, cleanup } = await createIsolatedTestServer();
  const mobileAuth = createAuthService({ baseUrl });

  try {
    // 1. Admin settings + profile + password change
    const adminLogin = await mobileAuth.loginInstitution({
      identifier: 'ADM-001',
      password: 'AdminPassword#2026',
    });
    const settings = await mobileAuth.fetchAdminSettings(adminLogin.token);
    assert.equal(settings.policy.institutionDomain, 'averra.edu');

    const updatedProf = await mobileAuth.updateAdminProfile(adminLogin.token, {
      name: 'Averra Lead Admin',
      email: 'lead.admin@averra.edu',
    });
    assert.equal(updatedProf.admin.name, 'Averra Lead Admin');

    const adminPw = await mobileAuth.changePassword({
      token: adminLogin.token,
      currentPassword: 'AdminPassword#2026',
      newPassword: 'LeadAdminPassword#99',
    });
    assert.equal(adminPw.user.role, ROLES.ADMIN);

    // 2. Teacher creates class + starts session + Student joins & marks rotating code
    const teacherLogin = await mobileAuth.loginInstitution({
      identifier: 'TCH-101',
      password: 'InitialTemp#101',
    });
    const studentLogin = await mobileAuth.loginStudent({
      identifier: 'STU-201',
      password: 'StudentPass#201',
    });

    const createdClassXyz = await mobileAuth.createTeacherClass(teacherLogin.token, {
      subjectName: 'XYZ',
      topic: 'Recursion & Trees',
    });
    const xyzCls = createdClassXyz.class;
    assert.equal(xyzCls.subjectName, 'XYZ');
    assert.equal(xyzCls.joinCode, undefined);

    // Start XYZ session (student misses it -> 0/1 = 0%)
    await mobileAuth.startTeacherAttendanceSession(
      teacherLogin.token,
      xyzCls.id,
      { rotationIntervalSeconds: 30 }
    );

    const createdClassTest = await mobileAuth.createTeacherClass(teacherLogin.token, {
      subjectName: 'TEST',
      topic: 'Consensus',
    });
    const testCls = createdClassTest.class;

    const startedTest = await mobileAuth.startTeacherAttendanceSession(
      teacherLogin.token,
      testCls.id,
      { rotationIntervalSeconds: 30 }
    );
    const testSession = startedTest.session;
    const oldCode = testSession.currentCode;

    // Rotate code and confirm old code fails as expired while rotated code succeeds
    const rotated = await mobileAuth.rotateTeacherSessionCode(
      teacherLogin.token,
      testSession.id
    );
    const freshCode = rotated.session.currentCode;
    assert.notEqual(freshCode, oldCode);

    await assert.rejects(
      () =>
        mobileAuth.markStudentAttendance(studentLogin.token, testSession.id, {
          code: oldCode,
        }),
      (err) => err instanceof ApiError && err.code === 'ATTENDANCE_CODE_EXPIRED'
    );

    const marked = await mobileAuth.markStudentAttendance(
      studentLogin.token,
      testSession.id,
      { code: freshCode }
    );
    assert.match(marked.message, /TEST/);

    await mobileAuth.endTeacherAttendanceSession(teacherLogin.token, testSession.id);

    const report = await mobileAuth.fetchTeacherClassReport(
      teacherLogin.token,
      testCls.id
    );
    // STU-201 marked Present, inactive student is not active (0.5 vs 1 active enrolled student? Wait: inactive student filtered out -> only STU-201 active -> 100%!)
    assert.equal(report.summary.overallPercentage, 100);

    // Overall student attendance across XYZ (0/1) + TEST (1/1) MUST equal 1/2 (50%)!
    const stuHist = await mobileAuth.fetchStudentAttendanceHistory(studentLogin.token);
    assert.equal(stuHist.overall.attended, 1);
    assert.equal(stuHist.overall.total, 2);
    assert.equal(stuHist.overall.percentage, 50);

    // 3. Transient GET network drop recovers automatically via single safe retry
    let attemptCount = 0;
    const flakyAuth = createAuthService({
      baseUrl,
      fetchImpl: async (url, init) => {
        attemptCount += 1;
        if (attemptCount === 1) {
          throw new TypeError('Network request failed');
        }
        return globalThis.fetch(url, init);
      },
    });
    const recoveredDash = await flakyAuth.fetchStudentDashboard(studentLogin.token);
    assert.equal(attemptCount, 2);
    assert.equal(recoveredDash.attendanceSummary.percentage, 50);

    // Unreachable backend surfaces clean ApiError with isNetworkError
    const offlineAuth = createAuthService({
      baseUrl,
      fetchImpl: async () => {
        throw new TypeError('Offline');
      },
    });
    await assert.rejects(
      () =>
        offlineAuth.markStudentAttendance(studentLogin.token, testSession.id, {
          code: '123456',
        }),
      (err) => err instanceof ApiError && err.isNetworkError === true
    );
  } finally {
    await cleanup();
  }

  // 4. Verify all required UI route screens exist and contain real feature wiring (zero placeholders)
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const screenPaths = [
    'src/app/admin-portal/settings.js',
    'src/app/teacher-dashboard.js',
    'src/app/teacher-portal/classes.js',
    'src/app/teacher-portal/class-details.js',
    'src/app/teacher-portal/session.js',
    'src/app/teacher-portal/reports.js',
    'src/app/teacher-portal/notifications.js',
    'src/app/student-dashboard.js',
    'src/app/student-portal/classes.js',
    'src/app/student-portal/class-details.js',
    'src/app/student-portal/mark-attendance.js',
    'src/app/student-portal/attendance.js',
    'src/app/student-portal/notifications.js',
    'src/services/notificationService.js',
    'src/hooks/useForegroundRefresh.js',
  ];

  for (const relPath of screenPaths) {
    const content = await fs.readFile(path.join(projectRoot, relPath), 'utf8');
    assert.ok(content.length > 100, `Expected non-empty module at ${relPath}`);
    assert.doesNotMatch(
      content,
      /AdminSectionPlaceholder/,
      `Unexpected placeholder reference in ${relPath}`
    );
  }
});

test('Demo Credentials UI cards match backend demo credentials and copy cleanly without exposing Admin secrets', async () => {
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const [institutionLoginSource, studentLoginSource, demoCardSource] =
    await Promise.all([
      fs.readFile(path.join(projectRoot, 'src/app/institution-login.js'), 'utf8'),
      fs.readFile(path.join(projectRoot, 'src/app/student-login.js'), 'utf8'),
      fs.readFile(
        path.join(projectRoot, 'src/components/DemoCredentialsCard.js'),
        'utf8'
      ),
    ]);

  // Verify DemoCredentialsCard uses Clipboard and clearly labels testing credentials
  assert.match(demoCardSource, /Clipboard\.setStringAsync\(/);
  assert.match(demoCardSource, /Demo Credentials/);
  assert.match(demoCardSource, /Testing Only/);

  // Teacher Login screen displays exact Demo Teacher credentials without Admin credentials
  assert.match(institutionLoginSource, /<DemoCredentialsCard/);
  assert.match(institutionLoginSource, /demo\.teacher@averra\.edu/);
  assert.match(institutionLoginSource, /Teacher@123/);
  assert.doesNotMatch(institutionLoginSource, /ADM-001/);
  assert.doesNotMatch(institutionLoginSource, /anuj@averra\.edu/);

  // Student Login screen displays exact Demo Student credentials
  assert.match(studentLoginSource, /<DemoCredentialsCard/);
  assert.match(studentLoginSource, /stu26a0001/);
  assert.match(studentLoginSource, /stu26a0001@averra\.edu/);
  assert.match(studentLoginSource, /Student@123/);
});
