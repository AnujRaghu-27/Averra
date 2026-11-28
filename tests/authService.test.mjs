import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ApiError, createAuthService } from '../src/services/createAuthService.js';

const require = createRequire(import.meta.url);
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'mobile-integration-test-jwt-secret-key-32-chars';

const { createApp } = require('../backend/src/app');
const { createAuthMiddleware } = require('../backend/src/middleware/authMiddleware');
const {
  ACCOUNT_STATUS,
  ROLES,
  createAdminRecord,
  createStudentRecord,
  createTeacherRecord,
} = require('../backend/src/models/accountModel');
const { createAdminRouter } = require('../backend/src/routes/adminRoutes');
const { createAuthRouter } = require('../backend/src/routes/authRoutes');
const { createTeacherRouter } = require('../backend/src/routes/teacherRoutes');
const { ensureInitialAdmin } = require('../backend/src/services/adminBootstrapService');
const { createAdminService } = require('../backend/src/services/adminService');
const { createAuthService: createBackendAuthService } = require('../backend/src/services/authService');
const { hashPassword } = require('../backend/src/services/passwordService');
const { createAccountStore } = require('../backend/src/storage/accountStore');
const { createTokenRevocationStore } = require('../backend/src/storage/tokenRevocationStore');

async function createIsolatedTestServer() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'averra-e2e-'));
  const accountsFile = path.join(tmpDir, 'accounts.json');
  const revocationFile = path.join(tmpDir, 'revoked-tokens.json');

  const store = createAccountStore(accountsFile);
  const revocationStore = createTokenRevocationStore(revocationFile);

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

  const backendAuthService = createBackendAuthService({ store, revocationStore });
  const backendAdminService = createAdminService({ store });
  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const authRouter = createAuthRouter({
    service: backendAuthService,
    authGuard: authMiddleware.authenticate,
  });
  const adminRouter = createAdminRouter({
    service: backendAdminService,
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
  });
  const teacherRouter = createTeacherRouter({
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
    passwordGuard: authMiddleware.requirePasswordChanged,
  });

  const app = createApp({
    customAuthRouter: authRouter,
    customAdminRouter: adminRouter,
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
    await assert.rejects(() => fs.access(path.resolve('src/app/admin-portal/login.js')));
    await assert.rejects(() => fs.access(path.resolve('src/app/teacher-login.js')));

    const welcomeSrc = await fs.readFile(path.resolve('src/app/index.js'), 'utf8');
    assert.equal(welcomeSrc.includes('Admin Login'), false);
    assert.equal(welcomeSrc.includes('/admin-portal/login'), false);
    assert.equal(welcomeSrc.includes('/institution-login'), true);

    const institutionLoginSrc = await fs.readFile(path.resolve('src/app/institution-login.js'), 'utf8');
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

    // 2 & 5. First-time Teacher credentials through Institution Login -> requiresPasswordChange=true
    const firstTeacherLogin = await mobileAuth.loginInstitution({
      identifier: 'tch-101',
      password: 'InitialTemp#101',
    });
    assert.equal(firstTeacherLogin.user.role, ROLES.TEACHER);
    assert.equal(firstTeacherLogin.requiresPasswordChange, true);

    await assert.rejects(
      () => mobileAuth.fetchTeacherDashboard(firstTeacherLogin.token),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED'
    );

    // Teacher completes mandatory password change -> subsequent login returns requiresPasswordChange=false
    const changed = await mobileAuth.changePassword({
      token: firstTeacherLogin.token,
      currentPassword: 'InitialTemp#101',
      newPassword: 'TeacherUpdated#2026',
    });
    assert.equal(changed.user.mustChangePassword, false);

    // 4. Returning Teacher through Institution Login -> redirects directly to Teacher Dashboard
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
