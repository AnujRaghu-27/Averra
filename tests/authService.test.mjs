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
  createStudentRecord,
  createTeacherRecord,
} = require('../backend/src/models/accountModel');
const { createAuthRouter } = require('../backend/src/routes/authRoutes');
const { createTeacherRouter } = require('../backend/src/routes/teacherRoutes');
const { ensureInitialAdmin } = require('../backend/src/services/adminBootstrapService');
const { createAuthService: createBackendAuthService } = require('../backend/src/services/authService');
const { hashPassword } = require('../backend/src/services/passwordService');
const { createAccountStore } = require('../backend/src/storage/accountStore');
const { createTokenRevocationStore } = require('../backend/src/storage/tokenRevocationStore');

test('Teacher auth flow end-to-end across all 13 scenarios + Admin preservation', async () => {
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
  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const authRouter = createAuthRouter({
    service: backendAuthService,
    authGuard: authMiddleware.authenticate,
  });
  const teacherRouter = createTeacherRouter({
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
    passwordGuard: authMiddleware.requirePasswordChanged,
  });

  const app = createApp({
    customAuthRouter: authRouter,
    customTeacherRouter: teacherRouter,
    configureRoutes: (expressApp) => {
      expressApp.get(
        '/api/admin/protected',
        authMiddleware.authenticate,
        authMiddleware.authorizeRoles(ROLES.ADMIN),
        (_req, res) => res.status(200).json({ ok: true })
      );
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
  const mobileAuth = createAuthService({ baseUrl });

  try {
    // Existing Admin login still works
    const adminRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@averra.edu',
        password: 'AdminPassword#2026',
      }),
    });
    assert.equal(adminRes.status, 200);
    const adminData = await adminRes.json();
    assert.equal(adminData.user.role, ROLES.ADMIN);

    // Scenario 3: Incorrect password
    await assert.rejects(
      () =>
        mobileAuth.loginTeacher({
          identifier: 'TCH-101',
          password: 'WrongPassword#999',
        }),
      (err) => err instanceof ApiError && err.status === 401
    );

    // Scenario 4: Non-existent Teacher account
    await assert.rejects(
      () =>
        mobileAuth.loginTeacher({
          identifier: 'TCH-999',
          password: 'InitialTemp#101',
        }),
      (err) => err instanceof ApiError && err.status === 401
    );

    // Scenario 5: Inactive Teacher account
    await assert.rejects(
      () =>
        mobileAuth.loginTeacher({
          identifier: 'TCH-102',
          password: 'InactivePass#102',
        }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
    );

    // Scenario 9: Unauthenticated access to Teacher Dashboard
    await assert.rejects(
      () => mobileAuth.fetchTeacherDashboard(''),
      (err) => err instanceof ApiError && err.status === 401
    );

    // Scenario 1 & 6: Valid Teacher ID login on first-time login
    const firstLogin = await mobileAuth.loginTeacher({
      identifier: 'tch-101',
      password: 'InitialTemp#101',
    });
    assert.equal(firstLogin.requiresPasswordChange, true);
    assert.equal(firstLogin.user.teacherId, 'TCH-101');
    assert.equal('passwordHash' in firstLogin.user, false);

    // First-time teacher cannot access Teacher Dashboard before changing password
    await assert.rejects(
      () => mobileAuth.fetchTeacherDashboard(firstLogin.token),
      (err) =>
        err instanceof ApiError &&
        err.status === 403 &&
        err.code === 'PASSWORD_CHANGE_REQUIRED'
    );

    // Scenario 7: Mandatory password change
    const updatedSession = await mobileAuth.changePassword({
      token: firstLogin.token,
      currentPassword: 'InitialTemp#101',
      newPassword: 'UpdatedTeacherPass#2026',
    });
    assert.equal(updatedSession.user.mustChangePassword, false);
    assert.ok(updatedSession.token);

    // Old temporary password fails after change; old token is revoked
    await assert.rejects(
      () =>
        mobileAuth.loginTeacher({
          identifier: 'TCH-101',
          password: 'InitialTemp#101',
        }),
      (err) => err instanceof ApiError && err.status === 401
    );
    await assert.rejects(
      () => mobileAuth.fetchCurrentUser(firstLogin.token),
      (err) => err instanceof ApiError && err.status === 401
    );

    // Scenario 2 & 8: Login after password change using institutional email
    const emailLogin = await mobileAuth.loginTeacher({
      identifier: 'elena.rostova@averra.edu',
      password: 'UpdatedTeacherPass#2026',
    });
    assert.equal(emailLogin.requiresPasswordChange, false);

    // Scenario 11: Session restore / persistence verification
    const restoredMe = await mobileAuth.fetchCurrentUser(emailLogin.token);
    assert.equal(restoredMe.user.teacherId, 'TCH-101');
    const dashboardData = await mobileAuth.fetchTeacherDashboard(emailLogin.token);
    assert.equal(dashboardData.teacher.email, 'elena.rostova@averra.edu');

    // Scenario 10: Teacher cannot access Admin or Student protected backend routes
    const adminAttempt = await fetch(`${baseUrl}/api/admin/protected`, {
      headers: { Authorization: `Bearer ${emailLogin.token}` },
    });
    assert.equal(adminAttempt.status, 403);

    const studentAttempt = await fetch(`${baseUrl}/api/student/protected`, {
      headers: { Authorization: `Bearer ${emailLogin.token}` },
    });
    assert.equal(studentAttempt.status, 403);

    // Scenario 12: Logout revokes token and blocks subsequent protected access
    await mobileAuth.logout(emailLogin.token);
    await assert.rejects(
      () => mobileAuth.fetchTeacherDashboard(emailLogin.token),
      (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
    );

    // Scenario 13: Network / backend unavailable error
    const offlineAuth = createAuthService({
      baseUrl: 'http://127.0.0.1:1',
      timeoutMs: 1000,
    });
    await assert.rejects(
      () =>
        offlineAuth.loginTeacher({
          identifier: 'TCH-101',
          password: 'UpdatedTeacherPass#2026',
        }),
      (err) => err instanceof ApiError && err.isNetworkError === true && err.code === 'NETWORK_ERROR'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
