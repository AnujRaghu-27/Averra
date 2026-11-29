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
const { createAdminRouter } = require('../src/routes/adminRoutes');
const { createAuthRouter } = require('../src/routes/authRoutes');
const { createStudentRouter } = require('../src/routes/studentRoutes');
const { createTeacherRouter } = require('../src/routes/teacherRoutes');
const { ensureInitialAdmin } = require('../src/services/adminBootstrapService');
const { createAdminService } = require('../src/services/adminService');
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

    // 2. Institution login supports Teacher ID with initial password and allows immediate dashboard access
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
    assert.equal(teacherBody.requiresPasswordChange, false);
    assert.equal(teacherBody.user.teacherId, 'TCH-001');

    const initialDashRes = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${teacherBody.token}` },
    });
    assert.equal(initialDashRes.status, 200);

    // 3. Role authorization rejects admin token on teacher dashboard
    const wrongRoleRes = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${adminBody.token}` },
    });
    assert.equal(wrongRoleRes.status, 403);

    // 4. Teacher can optionally change password, clearing mustChangePassword and continuing protected access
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

    // Old token before password change is revoked after password update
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

test('Admin student creation generates sequential stu26a0001@averra.edu IDs, initial passwords, and protected Student Dashboard API', async () => {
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
      name: 'Existing Teacher',
      teacherId: 'TCH-010',
      email: 'teacher10@averra.edu',
      passwordHash: await hashPassword('TeacherPass#10', 10),
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: false,
    })
  );

  const authService = createAuthService({ store, revocationStore });
  const adminService = createAdminService({ store });
  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const authRouter = createAuthRouter({
    service: authService,
    authGuard: authMiddleware.authenticate,
  });
  const adminRouter = createAdminRouter({
    service: adminService,
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
  });
  const studentRouter = createStudentRouter({
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
    passwordGuard: authMiddleware.requirePasswordChanged,
  });
  const teacherRouter = createTeacherRouter({
    authGuard: authMiddleware.authenticate,
    roleGuard: authMiddleware.authorizeRoles,
  });

  const app = createApp({
    customAuthRouter: authRouter,
    customAdminRouter: adminRouter,
    customStudentRouter: studentRouter,
    customTeacherRouter: teacherRouter,
  });

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Admin and Teacher log in via existing Institution login
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/institution/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'ADM-001',
        password: 'AdminSecretPassword#1',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminBody = await adminLoginRes.json();

    const teacherLoginRes = await fetch(`${baseUrl}/api/auth/institution/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'TCH-010',
        password: 'TeacherPass#10',
      }),
    });
    assert.equal(teacherLoginRes.status, 200);
    const teacherBody = await teacherLoginRes.json();

    // 2. Non-admin (Teacher) cannot create student accounts
    const forbiddenCreateRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teacherBody.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Blocked Student' }),
    });
    assert.equal(forbiddenCreateRes.status, 403);

    // 3. First student created gets stu26a0001 / stu26a0001@averra.edu and initialPassword stu26a0001
    const firstCreateRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBody.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Aarav Patel', year: '26', series: 'a' }),
    });
    assert.equal(firstCreateRes.status, 201);
    const firstCreated = await firstCreateRes.json();
    assert.equal(firstCreated.account.studentId, 'stu26a0001');
    assert.equal(firstCreated.account.email, 'stu26a0001@averra.edu');
    assert.equal(firstCreated.account.mustChangePassword, true);
    assert.equal(firstCreated.initialPassword, 'stu26a0001');
    assert.equal('passwordHash' in firstCreated.account, false);

    // 4. Simultaneous student creations allocate strictly unique sequential IDs (0002..0005)
    const concurrentResponses = await Promise.all(
      ['Neha Rao', 'Kabir Verma', 'Maya Nair', 'Rohan Das'].map((studentName) =>
        fetch(`${baseUrl}/api/admin/accounts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminBody.token}`,
          },
          body: JSON.stringify({ role: 'student', name: studentName, year: '26', series: 'a' }),
        })
      )
    );
    const concurrentBodies = await Promise.all(
      concurrentResponses.map(async (res) => {
        assert.equal(res.status, 201);
        return res.json();
      })
    );
    const allocatedIds = concurrentBodies.map((b) => b.account.studentId).sort();
    assert.deepEqual(allocatedIds, [
      'stu26a0002',
      'stu26a0003',
      'stu26a0004',
      'stu26a0005',
    ]);
    for (const item of concurrentBodies) {
      assert.equal(item.account.email, `${item.account.studentId}@averra.edu`);
      assert.equal(item.initialPassword, item.account.studentId);
    }

    // 5. Initial password is never stored in plain text or exposed in account listings
    const rawDisk = await fs.readFile(storageFile, 'utf8');
    assert.equal(rawDisk.includes('"passwordHash": "stu26a0001"'), false);
    assert.equal(rawDisk.includes('"initialPassword"'), false);

    const listRes = await fetch(`${baseUrl}/api/admin/accounts?role=student`, {
      headers: { Authorization: `Bearer ${adminBody.token}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.accounts.length, 5);
    for (const acc of listBody.accounts) {
      assert.equal('initialPassword' in acc, false);
      assert.equal('passwordHash' in acc, false);
    }

    // 6. Student logs in with initial password and immediately accesses protected Student Dashboard
    const studentLoginEmailRes = await fetch(`${baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'stu26a0001@averra.edu',
        password: 'stu26a0001',
      }),
    });
    assert.equal(studentLoginEmailRes.status, 200);
    const studentLoginBody = await studentLoginEmailRes.json();
    assert.equal(studentLoginBody.requiresPasswordChange, false);
    assert.equal('initialPassword' in studentLoginBody, false);

    const initialDashRes = await fetch(`${baseUrl}/api/student/dashboard`, {
      headers: { Authorization: `Bearer ${studentLoginBody.token}` },
    });
    assert.equal(initialDashRes.status, 200);
    const initialDashBody = await initialDashRes.json();
    assert.equal(initialDashBody.student.studentId, 'stu26a0001');

    // 7. Student can optionally change password -> old token revoked, new token continues accessing Student Dashboard
    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentLoginBody.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'stu26a0001',
        newPassword: 'StudentNewPass#2026',
      }),
    });
    assert.equal(changeRes.status, 200);
    const changeBody = await changeRes.json();
    assert.equal(changeBody.user.mustChangePassword, false);

    const allowedDashRes = await fetch(`${baseUrl}/api/student/dashboard`, {
      headers: { Authorization: `Bearer ${changeBody.token}` },
    });
    assert.equal(allowedDashRes.status, 200);
    const allowedDashBody = await allowedDashRes.json();
    assert.equal(allowedDashBody.student.studentId, 'stu26a0001');

    // 8. Role protection: Admin, Teacher, and unauthenticated requests cannot access /api/student/dashboard,
    // and Student cannot access /api/teacher/dashboard or /api/admin/dashboard
    const unauthStudentDash = await fetch(`${baseUrl}/api/student/dashboard`);
    assert.equal(unauthStudentDash.status, 401);

    const adminOnStudentDash = await fetch(`${baseUrl}/api/student/dashboard`, {
      headers: { Authorization: `Bearer ${adminBody.token}` },
    });
    assert.equal(adminOnStudentDash.status, 403);

    const teacherOnStudentDash = await fetch(`${baseUrl}/api/student/dashboard`, {
      headers: { Authorization: `Bearer ${teacherBody.token}` },
    });
    assert.equal(teacherOnStudentDash.status, 403);

    const studentOnTeacherDash = await fetch(`${baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${changeBody.token}` },
    });
    assert.equal(studentOnTeacherDash.status, 403);

    const studentOnAdminDash = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${changeBody.token}` },
    });
    assert.equal(studentOnAdminDash.status, 403);

    // 9. Student login by ID (stu26a0002) works as well, and duplicate prevention skips pre-existing manual IDs
    await store.createAccount(
      ROLES.STUDENT,
      createStudentRecord({
        name: 'Prebooked Student',
        studentId: 'stu26a0006',
        email: 'stu26a0006@averra.edu',
        passwordHash: await hashPassword('ManualPass#0006', 10),
        status: ACCOUNT_STATUS.ACTIVE,
        mustChangePassword: true,
      })
    );
    const afterPrebookedRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBody.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Next Student', year: '26', series: 'a' }),
    });
    assert.equal(afterPrebookedRes.status, 201);
    const afterPrebooked = await afterPrebookedRes.json();
    assert.equal(afterPrebooked.account.studentId, 'stu26a0007');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('accountStore validates year/series directly and rolls over series after stu26a9999 to stu26b0001', async () => {
  const tmpDir = await createTempDir();
  const storageFile = path.join(tmpDir, 'accounts.json');
  const store = createAccountStore(storageFile);
  await store.init();

  try {
    // 1. Direct store-level validation rejects malformed year, series, and empty name
    await assert.rejects(
      () =>
        store.createStudentWithGeneratedId({
          name: 'Bad Year',
          year: '2026',
          series: 'a',
          hashPasswordFn: (pwd) => hashPassword(pwd, 10),
        }),
      (err) => err.code === 'VALIDATION_ERROR'
    );

    await assert.rejects(
      () =>
        store.createStudentWithGeneratedId({
          name: 'Regex Injection Attempt',
          year: '.*',
          series: 'a',
          hashPasswordFn: (pwd) => hashPassword(pwd, 10),
        }),
      (err) => err.code === 'VALIDATION_ERROR'
    );

    await assert.rejects(
      () =>
        store.createStudentWithGeneratedId({
          name: 'Bad Series',
          year: '26',
          series: 'ab',
          hashPasswordFn: (pwd) => hashPassword(pwd, 10),
        }),
      (err) => err.code === 'VALIDATION_ERROR'
    );

    await assert.rejects(
      () =>
        store.createStudentWithGeneratedId({
          name: '   ',
          year: '26',
          series: 'a',
          hashPasswordFn: (pwd) => hashPassword(pwd, 10),
        }),
      (err) => err.code === 'VALIDATION_ERROR'
    );

    // 2. Rollover after stu26a9999 -> stu26b0001, then stu26b0002
    await store.createAccount(
      ROLES.STUDENT,
      createStudentRecord({
        name: 'Last A Series Student',
        studentId: 'stu26a9999',
        email: 'stu26a9999@averra.edu',
        passwordHash: await hashPassword('stu26a9999', 10),
        status: ACCOUNT_STATUS.ACTIVE,
        mustChangePassword: true,
      })
    );

    const rolledFirst = await store.createStudentWithGeneratedId({
      name: 'First B Series Student',
      year: '26',
      series: 'A',
      hashPasswordFn: (pwd) => hashPassword(pwd, 10),
    });
    assert.equal(rolledFirst.account.studentId, 'stu26b0001');
    assert.equal(rolledFirst.account.email, 'stu26b0001@averra.edu');
    assert.equal(rolledFirst.initialPassword, 'stu26b0001');

    const rolledSecond = await store.createStudentWithGeneratedId({
      name: 'Second B Series Student',
      year: '26',
      series: 'a',
      hashPasswordFn: (pwd) => hashPassword(pwd, 10),
    });
    assert.equal(rolledSecond.account.studentId, 'stu26b0002');
    assert.equal(rolledSecond.account.email, 'stu26b0002@averra.edu');
    assert.equal(rolledSecond.initialPassword, 'stu26b0002');

    // 3. Exhausting series 'z' at 9999 throws SEQUENCE_EXHAUSTED cleanly
    await store.createAccount(
      ROLES.STUDENT,
      createStudentRecord({
        name: 'Last Z Series Student',
        studentId: 'stu26z9999',
        email: 'stu26z9999@averra.edu',
        passwordHash: await hashPassword('stu26z9999', 10),
        status: ACCOUNT_STATUS.ACTIVE,
        mustChangePassword: true,
      })
    );

    await assert.rejects(
      () =>
        store.createStudentWithGeneratedId({
          name: 'Overflow Student',
          year: '26',
          series: 'z',
          hashPasswordFn: (pwd) => hashPassword(pwd, 10),
        }),
      (err) => err.code === 'SEQUENCE_EXHAUSTED'
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Admin dashboard API returns accurate overview metrics, handles empty state, counts inactive accounts, and isolates non-admins', async () => {
  const tmpDir = await createTempDir();
  const storageFilePath = path.join(tmpDir, 'accounts.json');
  const revocationFilePath = path.join(tmpDir, 'revoked-tokens.json');
  const store = createAccountStore(storageFilePath);
  const revocationStore = createTokenRevocationStore(revocationFilePath);

  await store.init();
  await ensureInitialAdmin({
    store,
    adminConfig: {
      name: 'Principal Admin',
      adminId: 'ADM-001',
      email: 'admin@averra.edu',
      password: 'AdminSecretPassword#1',
    },
  });

  const authService = createAuthService({ store, revocationStore });
  const adminService = createAdminService({ store });
  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const app = createApp({
    customAuthRouter: createAuthRouter({
      service: authService,
      authGuard: authMiddleware.authenticate,
    }),
    customAdminRouter: createAdminRouter({
      service: adminService,
      authGuard: authMiddleware.authenticate,
      roleGuard: authMiddleware.authorizeRoles,
    }),
  });

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated access is blocked
    const unauthRes = await fetch(`${baseUrl}/api/admin/dashboard`);
    assert.equal(unauthRes.status, 401);

    // 2. Admin logs in -> initial empty account state returns zeroes and empty recentAccounts
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminLogin = await adminLoginRes.json();

    const emptyDashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    });
    assert.equal(emptyDashRes.status, 200);
    const emptyDash = await emptyDashRes.json();
    assert.deepEqual(emptyDash.overview, {
      totalTeachers: 0,
      totalStudents: 0,
      activeAccounts: 0,
      inactiveAccounts: 0,
      recentAccounts: [],
    });

    // 3. Create 1 active teacher, 1 inactive teacher, and 2 students (1 later deactivated)
    const activeTeacherRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        role: 'teacher',
        name: 'Active Teacher',
        roleId: 'TCH-011',
        email: 'tch11@averra.edu',
        password: 'TeacherPass#11',
      }),
    });
    assert.equal(activeTeacherRes.status, 201);
    const activeTeacher = await activeTeacherRes.json();

    await store.createAccount(
      ROLES.TEACHER,
      createTeacherRecord({
        name: 'Inactive Teacher',
        teacherId: 'TCH-012',
        email: 'tch12@averra.edu',
        passwordHash: await hashPassword('TeacherPass#12', 10),
        status: ACCOUNT_STATUS.INACTIVE,
        mustChangePassword: true,
      })
    );

    const firstStudentRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Student One', year: '26', series: 'a' }),
    });
    assert.equal(firstStudentRes.status, 201);
    const firstStudent = await firstStudentRes.json();

    const secondStudentRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ role: 'student', name: 'Student Two', year: '26', series: 'a' }),
    });
    assert.equal(secondStudentRes.status, 201);

    const deactivateStudentRes = await fetch(
      `${baseUrl}/api/admin/accounts/${firstStudent.account.id}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminLogin.token}`,
        },
        body: JSON.stringify({ status: 'inactive' }),
      }
    );
    assert.equal(deactivateStudentRes.status, 200);

    // 4. Overview updates dynamically with exact counts & recentAccounts without passwordHash
    const populatedDashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    });
    assert.equal(populatedDashRes.status, 200);
    const populatedDash = await populatedDashRes.json();
    assert.equal(populatedDash.overview.totalTeachers, 2);
    assert.equal(populatedDash.overview.totalStudents, 2);
    assert.equal(populatedDash.overview.activeAccounts, 2);
    assert.equal(populatedDash.overview.inactiveAccounts, 2);
    assert.equal(populatedDash.overview.recentAccounts.length, 4);
    for (const item of populatedDash.overview.recentAccounts) {
      assert.equal('passwordHash' in item, false);
      assert.ok(item.institutionalId);
      assert.ok(item.createdAt);
    }

    // 5. Teacher and Student tokens are rejected with 403 FORBIDDEN on /api/admin/dashboard
    const teacherLoginRes = await fetch(`${baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'TCH-011', password: 'TeacherPass#11' }),
    });
    const teacherLogin = await teacherLoginRes.json();
    const teacherAdminDashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${teacherLogin.token}` },
    });
    assert.equal(teacherAdminDashRes.status, 403);

    const studentLoginRes = await fetch(`${baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'stu26a0002', password: 'stu26a0002' }),
    });
    const studentLogin = await studentLoginRes.json();
    const studentAdminDashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${studentLogin.token}` },
    });
    assert.equal(studentAdminDashRes.status, 403);
    assert.ok(activeTeacher.account.id);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Admin Teacher Management endpoints cover CRUD, search/filter, duplicate/validation guards, status blocking, password reset, and persistence across restarts', async () => {
  const tmpDir = await createTempDir();
  const storageFilePath = path.join(tmpDir, 'accounts.json');
  const revocationFilePath = path.join(tmpDir, 'revoked-tokens.json');

  function startTestServer() {
    const store = createAccountStore(storageFilePath);
    const revocationStore = createTokenRevocationStore(revocationFilePath);
    const authService = createAuthService({ store, revocationStore });
    const adminService = createAdminService({ store });
    const authMiddleware = createAuthMiddleware({ store, revocationStore });
    const app = createApp({
      customAuthRouter: createAuthRouter({
        service: authService,
        authGuard: authMiddleware.authenticate,
      }),
      customAdminRouter: createAdminRouter({
        service: adminService,
        authGuard: authMiddleware.authenticate,
        roleGuard: authMiddleware.authorizeRoles,
      }),
      customTeacherRouter: createTeacherRouter({
        authGuard: authMiddleware.authenticate,
        roleGuard: authMiddleware.authorizeRoles,
      }),
    });
    const server = app.listen(0);
    return {
      store,
      baseUrl: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  }

  const firstRun = startTestServer();
  try {
    await firstRun.store.init();
    await ensureInitialAdmin({
      store: firstRun.store,
      adminConfig: {
        name: 'Principal Admin',
        adminId: 'ADM-001',
        email: 'admin@averra.edu',
        password: 'AdminSecretPassword#1',
      },
    });
    await firstRun.store.createStudentWithGeneratedId({
      name: 'Existing Student',
      year: '26',
      series: 'a',
      hashPasswordFn: (pwd) => hashPassword(pwd, 10),
    });

    const adminLoginRes = await fetch(`${firstRun.baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    const adminLogin = await adminLoginRes.json();

    // 1. Validation errors & duplicate Teacher ID / email checks
    const invalidRes = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        name: 'Bad Teacher',
        teacherId: 'TCH-301',
        email: 'not-an-email',
        password: 'short',
      }),
    });
    assert.equal(invalidRes.status, 400);

    const createOneRes = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        name: 'Dr. Kavita Mehta',
        teacherId: 'TCH-301',
        email: 'kavita@averra.edu',
        password: 'InitTeacher#301',
      }),
    });
    assert.equal(createOneRes.status, 201);
    const createdOne = await createOneRes.json();
    assert.equal(createdOne.teacher.role, ROLES.TEACHER);
    assert.equal(createdOne.teacher.status, ACCOUNT_STATUS.ACTIVE);
    assert.equal('passwordHash' in createdOne.teacher, false);

    // Client-supplied role override cannot escalate privileges
    const createTwoRes = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        role: 'admin',
        name: 'Prof. Arjun Rao',
        teacherId: 'TCH-302',
        email: 'arjun@averra.edu',
        password: 'InitTeacher#302',
      }),
    });
    assert.equal(createTwoRes.status, 201);
    const createdTwo = await createTwoRes.json();
    assert.equal(createdTwo.teacher.role, ROLES.TEACHER);

    // Duplicate ID & duplicate email rejected with 409
    const dupIdRes = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        name: 'Dup ID',
        teacherId: 'tch-301',
        email: 'unique@averra.edu',
        password: 'Password#123',
      }),
    });
    assert.equal(dupIdRes.status, 409);

    const dupEmailRes = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        name: 'Dup Email',
        teacherId: 'TCH-399',
        email: 'KAVITA@averra.edu',
        password: 'Password#123',
      }),
    });
    assert.equal(dupEmailRes.status, 409);

    // Verify no plaintext passwords saved in accounts.json
    const rawDiskText = await fs.readFile(storageFilePath, 'utf8');
    assert.equal(rawDiskText.includes('InitTeacher#301'), false);
    assert.equal(rawDiskText.includes('InitTeacher#302'), false);

    // 2. Teacher logs in while active, then Admin deactivates -> active token immediately blocked
    const tLoginRes = await fetch(`${firstRun.baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'TCH-301', password: 'InitTeacher#301' }),
    });
    assert.equal(tLoginRes.status, 200);
    const tSession = await tLoginRes.json();

    const activeDashRes = await fetch(`${firstRun.baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${tSession.token}` },
    });
    assert.equal(activeDashRes.status, 200);

    // Non-admin (Teacher & Student & Unauth) blocked from Teacher Management endpoints
    const unauthTeachers = await fetch(`${firstRun.baseUrl}/api/admin/teachers`);
    assert.equal(unauthTeachers.status, 401);
    const teacherAdminCall = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      headers: { Authorization: `Bearer ${tSession.token}` },
    });
    assert.equal(teacherAdminCall.status, 403);

    const sLoginRes = await fetch(`${firstRun.baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'stu26a0001', password: 'stu26a0001' }),
    });
    const sSession = await sLoginRes.json();
    const studentAdminCall = await fetch(`${firstRun.baseUrl}/api/admin/teachers`, {
      headers: { Authorization: `Bearer ${sSession.token}` },
    });
    assert.equal(studentAdminCall.status, 403);

    // Deactivate TCH-301
    const deactivateRes = await fetch(
      `${firstRun.baseUrl}/api/admin/teachers/${createdOne.teacher.id}/deactivate`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminLogin.token}` },
      }
    );
    assert.equal(deactivateRes.status, 200);
    assert.equal((await deactivateRes.json()).teacher.status, ACCOUNT_STATUS.INACTIVE);

    // Existing active session token is immediately rejected + fresh login rejected
    const blockedActiveRes = await fetch(`${firstRun.baseUrl}/api/teacher/dashboard`, {
      headers: { Authorization: `Bearer ${tSession.token}` },
    });
    assert.equal(blockedActiveRes.status, 403);

    const blockedReloginRes = await fetch(`${firstRun.baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'TCH-301', password: 'InitTeacher#301' }),
    });
    assert.equal(blockedReloginRes.status, 403);

    // 3. Search & filter (All, Active, Inactive, search by name/ID/email)
    const searchByNameRes = await fetch(
      `${firstRun.baseUrl}/api/admin/teachers?search=kavita`,
      { headers: { Authorization: `Bearer ${adminLogin.token}` } }
    );
    const searchByName = await searchByNameRes.json();
    assert.equal(searchByName.teachers.length, 1);
    assert.equal(searchByName.teachers[0].teacherId, 'TCH-301');
    assert.deepEqual(searchByName.summary, { total: 2, active: 1, inactive: 1 });

    const activeOnlyRes = await fetch(
      `${firstRun.baseUrl}/api/admin/teachers?status=active`,
      { headers: { Authorization: `Bearer ${adminLogin.token}` } }
    );
    const activeOnly = await activeOnlyRes.json();
    assert.equal(activeOnly.teachers.length, 1);
    assert.equal(activeOnly.teachers[0].teacherId, 'TCH-302');

    // 4. View details, reactivate, and reset password
    const detailsRes = await fetch(
      `${firstRun.baseUrl}/api/admin/teachers/${createdOne.teacher.id}`,
      { headers: { Authorization: `Bearer ${adminLogin.token}` } }
    );
    assert.equal(detailsRes.status, 200);
    const details = await detailsRes.json();
    assert.equal(details.teacher.teacherId, 'TCH-301');

    const activateRes = await fetch(
      `${firstRun.baseUrl}/api/admin/teachers/${createdOne.teacher.id}/activate`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminLogin.token}` },
      }
    );
    assert.equal(activateRes.status, 200);
    assert.equal((await activateRes.json()).teacher.status, ACCOUNT_STATUS.ACTIVE);

    const resetRes = await fetch(
      `${firstRun.baseUrl}/api/admin/teachers/${createdOne.teacher.id}/reset-password`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminLogin.token}`,
        },
        body: JSON.stringify({ newPassword: 'ResetTeacher#999' }),
      }
    );
    assert.equal(resetRes.status, 200);
  } finally {
    await firstRun.close();
  }

  // 5. Simulate backend restart: persisted changes & new password survive restart, old fails
  const secondRun = startTestServer();
  try {
    const oldPwdRes = await fetch(`${secondRun.baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'TCH-301', password: 'InitTeacher#301' }),
    });
    assert.equal(oldPwdRes.status, 401);

    const newPwdRes = await fetch(`${secondRun.baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'kavita@averra.edu', password: 'ResetTeacher#999' }),
    });
    assert.equal(newPwdRes.status, 200);
  } finally {
    await secondRun.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Admin Student Management endpoints cover auto ID/password generation, concurrent creation, search/filter/pagination, status blocking, auto password reset, and persistence', async () => {
  const tmpDir = await createTempDir();
  const storageFilePath = path.join(tmpDir, 'accounts.json');
  const revocationFilePath = path.join(tmpDir, 'revoked-tokens.json');

  function startTestServer() {
    const store = createAccountStore(storageFilePath);
    const revocationStore = createTokenRevocationStore(revocationFilePath);
    const authService = createAuthService({ store, revocationStore });
    const adminService = createAdminService({ store });
    const authMiddleware = createAuthMiddleware({ store, revocationStore });
    const app = createApp({
      customAuthRouter: createAuthRouter({
        service: authService,
        authGuard: authMiddleware.authenticate,
      }),
      customAdminRouter: createAdminRouter({
        service: adminService,
        authGuard: authMiddleware.authenticate,
        roleGuard: authMiddleware.authorizeRoles,
      }),
      customStudentRouter: createStudentRouter({
        authGuard: authMiddleware.authenticate,
        roleGuard: authMiddleware.authorizeRoles,
      }),
      customTeacherRouter: createTeacherRouter({
        authGuard: authMiddleware.authenticate,
        roleGuard: authMiddleware.authorizeRoles,
      }),
    });
    const server = app.listen(0);
    return {
      store,
      baseUrl: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  }

  const firstRun = startTestServer();
  let firstStudentId;
  let customPasswordStudentId;
  try {
    await firstRun.store.init();
    await ensureInitialAdmin({
      store: firstRun.store,
      adminConfig: {
        name: 'Principal Admin',
        adminId: 'ADM-001',
        email: 'admin@averra.edu',
        password: 'AdminSecretPassword#1',
      },
    });
    await firstRun.store.createAccount(
      ROLES.TEACHER,
      createTeacherRecord({
        name: 'Faculty Member',
        teacherId: 'TCH-501',
        email: 'faculty@averra.edu',
        passwordHash: await hashPassword('FacultyPass#501', 10),
        status: ACCOUNT_STATUS.ACTIVE,
        mustChangePassword: false,
      })
    );

    const adminLoginRes = await fetch(`${firstRun.baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    const adminLogin = await adminLoginRes.json();

    // 1. Validation (blank name) & ignore manual studentId/email/password/role overrides on POST /api/admin/students
    const invalidRes = await fetch(`${firstRun.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({ name: '   ' }),
    });
    assert.equal(invalidRes.status, 400);

    const createdRes = await fetch(`${firstRun.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLogin.token}`,
      },
      body: JSON.stringify({
        role: 'admin',
        studentId: 'CUSTOM-999',
        email: 'manual.override@other.edu',
        password: 'ManualPassword#999',
        name: 'Ananya Rao',
      }),
    });
    assert.equal(createdRes.status, 201);
    const createdBody = await createdRes.json();
    firstStudentId = createdBody.student.id;
    assert.equal(createdBody.student.role, ROLES.STUDENT);
    assert.equal(createdBody.student.status, ACCOUNT_STATUS.ACTIVE);
    assert.match(createdBody.student.studentId, /^stu\d{2}a0001$/);
    assert.equal(createdBody.student.email, `${createdBody.student.studentId}@averra.edu`);
    assert.equal(createdBody.initialPassword, createdBody.student.studentId);
    assert.equal('passwordHash' in createdBody.student, false);

    // 2. Manual pre-existing stuXXa0002 / stuXXa0002@averra.edu is skipped so duplicates never occur
    const yearPrefix = String(new Date().getFullYear()).slice(-2);
    await firstRun.store.createAccount(
      ROLES.STUDENT,
      createStudentRecord({
        name: 'Preallocated Duplicate Guard',
        studentId: `stu${yearPrefix}a0002`,
        email: `stu${yearPrefix}a0002@averra.edu`,
        passwordHash: await hashPassword(`stu${yearPrefix}a0002`, 10),
        status: ACCOUNT_STATUS.ACTIVE,
        mustChangePassword: true,
      })
    );

    // 3. Simultaneous student creations allocate unique matching ID + email triplets (0003, 0004, 0005)
    const concurrentCreated = await Promise.all(
      ['Rohan Das', 'Meera Iyer', 'Kabir Verma'].map((studentName) =>
        fetch(`${firstRun.baseUrl}/api/admin/students`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminLogin.token}`,
          },
          body: JSON.stringify({ name: studentName }),
        }).then(async (res) => {
          assert.equal(res.status, 201);
          return res.json();
        })
      )
    );
    const concurrentIds = concurrentCreated.map((item) => item.student.studentId).sort();
    assert.equal(new Set(concurrentIds).size, 3);
    assert.equal(concurrentIds[0], `stu${yearPrefix}a0003`);
    assert.equal(concurrentIds[1], `stu${yearPrefix}a0004`);
    assert.equal(concurrentIds[2], `stu${yearPrefix}a0005`);
    for (const item of concurrentCreated) {
      assert.equal(item.student.email, `${item.student.studentId}@averra.edu`);
      assert.equal(item.initialPassword, item.student.studentId);
    }
    customPasswordStudentId = concurrentCreated[0].student.id;

    // 4. Verify stored records only contain bcrypt passwordHash (never plaintext passwords)
    const parsedDisk = JSON.parse(await fs.readFile(storageFilePath, 'utf8'));
    const diskStudent = parsedDisk.accounts.students.find((s) => s.id === firstStudentId);
    assert.ok(diskStudent.passwordHash.startsWith('$2'));
    assert.notEqual(diskStudent.passwordHash, createdBody.initialPassword);
    assert.equal('initialPassword' in diskStudent, false);
    assert.equal('password' in diskStudent, false);

    // 5. Student changes password optionally, then active session gets blocked upon deactivation
    const stuLoginRes = await fetch(`${firstRun.baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: concurrentCreated[0].student.studentId,
        password: concurrentCreated[0].initialPassword,
      }),
    });
    assert.equal(stuLoginRes.status, 200);
    const stuSession = await stuLoginRes.json();

    const changePwdRes = await fetch(`${firstRun.baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${stuSession.token}`,
      },
      body: JSON.stringify({
        currentPassword: concurrentCreated[0].initialPassword,
        newPassword: 'StudentCustom#2026',
      }),
    });
    assert.equal(changePwdRes.status, 200);
    const changedStuSession = await changePwdRes.json();

    // Non-admins blocked from Student Management APIs
    assert.equal((await fetch(`${firstRun.baseUrl}/api/admin/students`)).status, 401);
    assert.equal(
      (
        await fetch(`${firstRun.baseUrl}/api/admin/students`, {
          headers: { Authorization: `Bearer ${changedStuSession.token}` },
        })
      ).status,
      403
    );

    const tLoginRes = await fetch(`${firstRun.baseUrl}/api/auth/teacher/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'TCH-501', password: 'FacultyPass#501' }),
    });
    const tSession = await tLoginRes.json();
    assert.equal(
      (
        await fetch(`${firstRun.baseUrl}/api/admin/students`, {
          headers: { Authorization: `Bearer ${tSession.token}` },
        })
      ).status,
      403
    );

    // Deactivate student -> active token and fresh login are rejected immediately
    const deactivateRes = await fetch(
      `${firstRun.baseUrl}/api/admin/students/${customPasswordStudentId}/deactivate`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminLogin.token}` },
      }
    );
    assert.equal(deactivateRes.status, 200);
    assert.equal((await deactivateRes.json()).student.status, ACCOUNT_STATUS.INACTIVE);

    assert.equal(
      (
        await fetch(`${firstRun.baseUrl}/api/student/dashboard`, {
          headers: { Authorization: `Bearer ${changedStuSession.token}` },
        })
      ).status,
      403
    );

    assert.equal(
      (
        await fetch(`${firstRun.baseUrl}/api/auth/student/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: concurrentCreated[0].student.studentId,
            password: 'StudentCustom#2026',
          }),
        })
      ).status,
      403
    );

    // 6. Search, status filter, pagination, and read-only nextPreview
    const pageOneRes = await fetch(
      `${firstRun.baseUrl}/api/admin/students?page=1&limit=2`,
      { headers: { Authorization: `Bearer ${adminLogin.token}` } }
    );
    const pageOne = await pageOneRes.json();
    assert.equal(pageOne.students.length, 2);
    assert.deepEqual(pageOne.summary, { total: 5, active: 4, inactive: 1 });
    assert.deepEqual(pageOne.pagination, {
      page: 1,
      limit: 2,
      total: 5,
      totalPages: 3,
      hasMore: true,
    });
    assert.deepEqual(pageOne.nextPreview, {
      studentId: `stu${yearPrefix}a0006`,
      email: `stu${yearPrefix}a0006@averra.edu`,
      initialPassword: `stu${yearPrefix}a0006`,
    });

    const inactiveFilterRes = await fetch(
      `${firstRun.baseUrl}/api/admin/students?status=inactive`,
      { headers: { Authorization: `Bearer ${adminLogin.token}` } }
    );
    const inactiveFilter = await inactiveFilterRes.json();
    assert.equal(inactiveFilter.students.length, 1);
    assert.equal(inactiveFilter.students[0].id, customPasswordStudentId);

    const searchByEmailRes = await fetch(
      `${firstRun.baseUrl}/api/admin/students?search=${encodeURIComponent(createdBody.student.email)}`,
      { headers: { Authorization: `Bearer ${adminLogin.token}` } }
    );
    const searchByEmail = await searchByEmailRes.json();
    assert.equal(searchByEmail.students.length, 1);
    assert.equal(searchByEmail.students[0].id, firstStudentId);

    // 7. Reactivate and auto-reset Student password (derives initial password from studentId)
    const activateRes = await fetch(
      `${firstRun.baseUrl}/api/admin/students/${customPasswordStudentId}/activate`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminLogin.token}` },
      }
    );
    assert.equal(activateRes.status, 200);

    const resetRes = await fetch(
      `${firstRun.baseUrl}/api/admin/students/${customPasswordStudentId}/reset-password`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminLogin.token}` },
      }
    );
    assert.equal(resetRes.status, 200);
    const resetBody = await resetRes.json();
    assert.equal(resetBody.initialPassword, concurrentCreated[0].student.studentId);
    assert.equal('passwordHash' in resetBody.student, false);
  } finally {
    await firstRun.close();
  }

  // 8. Verify persistence across simulated server restart (old custom password fails, reset works, optional dashboard access)
  const secondRun = startTestServer();
  try {
    const detailsRes = await fetch(`${secondRun.baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ADM-001', password: 'AdminSecretPassword#1' }),
    });
    const adminSecond = await detailsRes.json();
    const fetchedDetailsRes = await fetch(
      `${secondRun.baseUrl}/api/admin/students/${customPasswordStudentId}`,
      { headers: { Authorization: `Bearer ${adminSecond.token}` } }
    );
    assert.equal(fetchedDetailsRes.status, 200);
    const fetchedDetails = await fetchedDetailsRes.json();

    const oldCustomLogin = await fetch(`${secondRun.baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: fetchedDetails.student.studentId,
        password: 'StudentCustom#2026',
      }),
    });
    assert.equal(oldCustomLogin.status, 401);

    const resetLogin = await fetch(`${secondRun.baseUrl}/api/auth/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: fetchedDetails.student.email,
        password: fetchedDetails.student.studentId,
      }),
    });
    assert.equal(resetLogin.status, 200);
    const resetSession = await resetLogin.json();
    assert.equal(resetSession.requiresPasswordChange, false);

    const dashAfterReset = await fetch(`${secondRun.baseUrl}/api/student/dashboard`, {
      headers: { Authorization: `Bearer ${resetSession.token}` },
    });
    assert.equal(dashAfterReset.status, 200);
  } finally {
    await secondRun.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
