const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-key-at-least-32-chars';

const { createApp } = require('../src/app');
const { createAuthMiddleware } = require('../src/middleware/authMiddleware');
const {
  ACCOUNT_STATUS,
  ROLES,
  createStudentRecord,
  createTeacherRecord,
} = require('../src/models/accountModel');
const { createAuthRouter } = require('../src/routes/authRoutes');
const { createTeacherRouter } = require('../src/routes/teacherRoutes');
const { ensureInitialAdmin } = require('../src/services/adminBootstrapService');
const { createAuthService } = require('../src/services/authService');
const { hashPassword, verifyPassword } = require('../src/services/passwordService');
const { createAccountStore } = require('../src/storage/accountStore');
const { createTokenRevocationStore } = require('../src/storage/tokenRevocationStore');

async function createTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'averra-backend-test-'));
}

test('passwordService hashes passwords securely and never matches plain text literally', async () => {
  const plain = 'StrongTeacherPass#2026';
  const hash = await hashPassword(plain, 10);

  assert.notEqual(hash, plain);
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyPassword(plain, hash), true);
  assert.equal(await verifyPassword('WrongPass#2026', hash), false);
});

test('accountStore persists accounts atomically across reloads and handles concurrent writes', async () => {
  const tmpDir = await createTempDir();
  const storageFile = path.join(tmpDir, 'private', 'accounts.json');

  try {
    const store1 = createAccountStore(storageFile);
    await store1.init();

    const teacherHash = await hashPassword('TempTeacherPass#1', 10);
    const studentHash = await hashPassword('TempStudentPass#1', 10);

    await Promise.all([
      store1.createAccount(
        ROLES.TEACHER,
        createTeacherRecord({
          name: 'Prof. Maya Lin',
          teacherId: 'TCH-101',
          email: 'maya.lin@averra.edu',
          passwordHash: teacherHash,
        })
      ),
      store1.createAccount(
        ROLES.STUDENT,
        createStudentRecord({
          name: 'Aarav Patel',
          studentId: 'STU-201',
          email: 'aarav.patel@averra.edu',
          passwordHash: studentHash,
        })
      ),
    ]);

    // Simulate server restart with a fresh store instance reading the same file.
    const store2 = createAccountStore(storageFile);
    const loadedTeacher = await store2.findByEmail('MAYA.LIN@averra.edu', ROLES.TEACHER);
    const loadedStudent = await store2.findByEmail('aarav.patel@averra.edu', ROLES.STUDENT);

    assert.ok(loadedTeacher);
    assert.equal(loadedTeacher.teacherId, 'TCH-101');
    assert.ok(loadedStudent);
    assert.equal(loadedStudent.studentId, 'STU-201');

    // Verify raw JSON file on disk contains bcrypt hashes, never plain-text passwords.
    const rawJson = await fs.readFile(storageFile, 'utf8');
    assert.equal(rawJson.includes('TempTeacherPass#1'), false);
    assert.equal(rawJson.includes('TempStudentPass#1'), false);
    assert.match(rawJson, /\$2[aby]\$/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('ensureInitialAdmin creates initial admin once with hashed password and skips subsequent runs', async () => {
  const tmpDir = await createTempDir();
  const storageFile = path.join(tmpDir, 'accounts.json');

  try {
    const store = createAccountStore(storageFile);

    await assert.rejects(
      () =>
        ensureInitialAdmin({
          store,
          adminConfig: {
            name: 'Admin',
            adminId: 'ADM-001',
            email: 'admin@averra.edu',
            password: 'change-this-strong-initial-password',
          },
        }),
      /placeholder/i
    );

    const first = await ensureInitialAdmin({
      store,
      adminConfig: {
        name: 'Averra Admin',
        adminId: 'ADM-001',
        email: 'admin@averra.edu',
        password: 'SuperSecureAdmin#2026',
      },
    });

    assert.equal(first.created, true);
    assert.equal(first.admin.email, 'admin@averra.edu');
    assert.equal('passwordHash' in first.admin, false);

    const second = await ensureInitialAdmin({
      store,
      adminConfig: {
        name: 'Another Admin',
        adminId: 'ADM-999',
        email: 'other@averra.edu',
        password: 'AnotherPassword#2026',
      },
    });

    assert.equal(second.created, false);
    assert.equal(second.reason, 'ADMIN_ALREADY_EXISTS');

    const rawJson = await fs.readFile(storageFile, 'utf8');
    assert.equal(rawJson.includes('SuperSecureAdmin#2026'), false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('auth routes enforce role login (ID or email), active status, password change, logout revocation, and strip passwordHash', async () => {
  const tmpDir = await createTempDir();
  const storageFile = path.join(tmpDir, 'accounts.json');
  const revocationFile = path.join(tmpDir, 'revoked-tokens.json');
  const store = createAccountStore(storageFile);
  const revocationStore = createTokenRevocationStore(revocationFile);

  await ensureInitialAdmin({
    store,
    adminConfig: {
      name: 'Averra Admin',
      adminId: 'ADM-001',
      email: 'admin@averra.edu',
      password: 'AdminSecretPassword#1',
    },
  });

  await store.createAccount(
    ROLES.TEACHER,
    createTeacherRecord({
      name: 'Active Teacher',
      teacherId: 'TCH-001',
      email: 'teacher@averra.edu',
      passwordHash: await hashPassword('TempTeacher#123', 10),
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: true,
    })
  );

  await store.createAccount(
    ROLES.STUDENT,
    createStudentRecord({
      name: 'Inactive Student',
      studentId: 'STU-002',
      email: 'inactive.student@averra.edu',
      passwordHash: await hashPassword('StudentPass#123', 10),
      status: ACCOUNT_STATUS.INACTIVE,
      mustChangePassword: true,
    })
  );

  const authService = createAuthService({ store, revocationStore });
  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const authRouter = createAuthRouter({
    service: authService,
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
  });

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Institution login supports Admin (by ID or email) and never returns passwordHash
    const adminRes = await fetch(`${baseUrl}/api/auth/institution/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'ADM-001',
        password: 'AdminSecretPassword#1',
      }),
    });
    assert.equal(adminRes.status, 200);
    const adminBody = await adminRes.json();
    assert.ok(adminBody.token);
    assert.equal(adminBody.user.role, ROLES.ADMIN);
    assert.equal(adminBody.requiresPasswordChange, false);
    assert.equal('passwordHash' in adminBody.user, false);

    // 2. Institution login supports Teacher ID and returns requiresPasswordChange=true
    const teacherRes = await fetch(`${baseUrl}/api/auth/institution/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'tch-001',
        password: 'TempTeacher#123',
      }),
    });
    assert.equal(teacherRes.status, 200);
    const teacherBody = await teacherRes.json();
    assert.equal(teacherBody.requiresPasswordChange, true);
    assert.equal(teacherBody.user.teacherId, 'TCH-001');

    const blockedRes = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${teacherBody.token}` },
    });
    assert.equal(blockedRes.status, 403);
    const blockedBody = await blockedRes.json();
    assert.equal(blockedBody.error.code, 'PASSWORD_CHANGE_REQUIRED');

    // 3. Role authorization rejects admin token on teacher dashboard
    const wrongRoleRes = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${adminBody.token}` },
    });
    assert.equal(wrongRoleRes.status, 403);

    // 4. Teacher changes password, clearing mustChangePassword and allowing protected access
    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teacherBody.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'TempTeacher#123',
        newPassword: 'NewTeacherPass#456',
      }),
    });
    assert.equal(changeRes.status, 200);
    const changeBody = await changeRes.json();
    assert.equal(changeBody.user.mustChangePassword, false);

    // Old temporary-password token is revoked after password change
    const oldTokenRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${teacherBody.token}` },
    });
    assert.equal(oldTokenRes.status, 401);

    const allowedRes = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${changeBody.token}` },
    });
    assert.equal(allowedRes.status, 200);

    // 5. Teacher can log in via institutional email with the new password
    const emailLoginRes = await fetch(`${baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'teacher@averra.edu',
        password: 'NewTeacherPass#456',
      }),
    });
    assert.equal(emailLoginRes.status, 200);
    const emailLoginBody = await emailLoginRes.json();
    assert.equal(emailLoginBody.requiresPasswordChange, false);

    // 6. Logout revokes the token and blocks subsequent access
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${emailLoginBody.token}` },
    });
    assert.equal(logoutRes.status, 200);

    const postLogoutRes = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${emailLoginBody.token}` },
    });
    assert.equal(postLogoutRes.status, 401);
    const postLogoutBody = await postLogoutRes.json();
    assert.equal(postLogoutBody.error.code, 'TOKEN_REVOKED');

    // 7. Inactive student login is rejected
    const inactiveRes = await fetch(`${baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'inactive.student@averra.edu',
        password: 'StudentPass#123',
      }),
    });
    assert.equal(inactiveRes.status, 403);
    const inactiveBody = await inactiveRes.json();
    assert.equal(inactiveBody.error.code, 'ACCOUNT_INACTIVE');

    // 8. No public registration or storage exposure exists
    const registerRes = await fetch(`${baseUrl}/api/auth/register`, { method: 'POST' });
    assert.equal(registerRes.status, 404);
    const storageRes = await fetch(`${baseUrl}/data/accounts.json`);
    assert.equal(storageRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
