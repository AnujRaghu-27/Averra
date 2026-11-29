const assert = require('node:assert/strict');
const fs = require('fs/promises');
const http = require('http');
const os = require('os');
const path = require('path');
const test = require('node:test');

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'demo-seed-test-secret-key-32-chars-min';

const { createApp } = require('../src/app');
const { createAuthMiddleware } = require('../src/middleware/authMiddleware');
const {
  ACCOUNT_STATUS,
  ROLES,
  createStudentRecord,
} = require('../src/models/accountModel');
const { createAdminRouter } = require('../src/routes/adminRoutes');
const { createAuthRouter } = require('../src/routes/authRoutes');
const { createStudentRouter } = require('../src/routes/studentRoutes');
const { createTeacherRouter } = require('../src/routes/teacherRoutes');
const { ensureInitialAdmin } = require('../src/services/adminBootstrapService');
const { createAdminService } = require('../src/services/adminService');
const { createAuthService } = require('../src/services/authService');
const {
  ensureDemoEnvironment,
  isValidSeedPassword,
} = require('../src/services/demoSeedService');
const { hashPassword } = require('../src/services/passwordService');
const { createStudentImportService } = require('../src/services/studentImportService');
const { createStudentService } = require('../src/services/studentService');
const { createTeacherService } = require('../src/services/teacherService');
const { createAccountStore } = require('../src/storage/accountStore');
const { createAttendanceStore } = require('../src/storage/attendanceStore');
const { createTokenRevocationStore } = require('../src/storage/tokenRevocationStore');

function getTestDemoConfig(overrides = {}) {
  return {
    enabled: true,
    teacher: {
      name: 'Demo Teacher',
      teacherId: 'DEMO-TCH-001',
      email: 'demo.teacher@averra.edu',
      password: 'Teacher@123',
      ...(overrides.teacher || {}),
    },
    student: {
      name: 'Demo Student',
      studentId: 'stu26a0001',
      email: 'stu26a0001@averra.edu',
      password: 'Student@123',
      ...(overrides.student || {}),
    },
  };
}

async function setupDemoTestServer() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'averra-demo-'));
  const store = createAccountStore(path.join(tmpDir, 'accounts.json'));
  const attStore = createAttendanceStore(path.join(tmpDir, 'attendance.json'));
  const revocationStore = createTokenRevocationStore(
    path.join(tmpDir, 'revoked.json')
  );

  await store.init();
  await attStore.init();

  await ensureInitialAdmin({
    store,
    adminConfig: {
      name: 'Real Institution Admin',
      adminId: 'ADM-001',
      email: 'admin@averra.edu',
      password: 'AdminSecretPassword#1',
    },
  });

  const authMiddleware = createAuthMiddleware({ store, revocationStore });
  const app = createApp({
    customAuthRouter: createAuthRouter({
      service: createAuthService({ store, revocationStore }),
      authGuard: authMiddleware.authenticate,
    }),
    customAdminRouter: createAdminRouter({
      service: createAdminService({ store }),
      importService: createStudentImportService({ store }),
      authGuard: authMiddleware.authenticate,
      roleGuard: authMiddleware.authorizeRoles,
    }),
    customTeacherRouter: createTeacherRouter({
      service: createTeacherService({ accounts: store, attendance: attStore }),
      authGuard: authMiddleware.authenticate,
      roleGuard: authMiddleware.authorizeRoles,
    }),
    customStudentRouter: createStudentRouter({
      service: createStudentService({ accounts: store, attendance: attStore }),
      authGuard: authMiddleware.authenticate,
      roleGuard: authMiddleware.authorizeRoles,
    }),
  });

  const server = await new Promise((resolve) => {
    const listener = http.createServer(app);
    listener.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function api(routePath, { method = 'GET', token, body } = {}) {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json };
  }

  return {
    tmpDir,
    store,
    attStore,
    api,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}

test('Demo seed creates isolated Demo Teacher and Demo Student, blocks institutional leakage, and resets safely', async () => {
  const env = await setupDemoTestServer();
  try {
    assert.equal(isValidSeedPassword('change-this-demo-teacher-password'), false);
    assert.equal(isValidSeedPassword('short'), false);
    assert.equal(isValidSeedPassword('Teacher@123'), true);

    // Seed demo environment cleanly
    const seedResult = await ensureDemoEnvironment({
      store: env.store,
      attendance: env.attStore,
      demoConfig: getTestDemoConfig(),
    });
    assert.equal(seedResult.conflicts.length, 0);
    assert.equal(seedResult.teacher.created, true);
    assert.equal(seedResult.student.created, true);
    assert.equal(seedResult.fixtures.createdClasses, 3);

    // Create a separate REAL institutional teacher & class BEFORE creating more real students
    const adminLogin = await env.api('/api/auth/admin/login', {
      method: 'POST',
      body: { identifier: 'ADM-001', password: 'AdminSecretPassword#1' },
    });
    const adminToken = adminLogin.json.token;

    const realTeacherRes = await env.api('/api/admin/teachers', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Prof. Real Faculty',
        teacherId: 'TCH-REAL-1',
        email: 'faculty@averra.edu',
        password: 'RealTeacherPass#1',
      },
    });
    assert.equal(realTeacherRes.status, 201);

    const realStudentRes = await env.api('/api/admin/students', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Real Enrolled Student' },
    });
    assert.equal(realStudentRes.status, 201);
    assert.equal(realStudentRes.json.student.studentId, 'stu26a0002');

    // Admin overview metrics exclude demo accounts cleanly
    const adminDash = await env.api('/api/admin/dashboard', { token: adminToken });
    assert.equal(adminDash.json.overview.totalTeachers, 1);
    assert.equal(adminDash.json.overview.totalStudents, 1);

    // Real teacher creates real institutional class & active session
    const realTeacherLogin = await env.api('/api/auth/teacher/login', {
      method: 'POST',
      body: { identifier: 'faculty@averra.edu', password: 'RealTeacherPass#1' },
    });
    const realTeacherToken = realTeacherLogin.json.token;

    const realClassRes = await env.api('/api/teacher/classes', {
      method: 'POST',
      token: realTeacherToken,
      body: { subjectName: 'Real Private Course', topic: 'Confidential Institutional' },
    });
    const realClass = realClassRes.json.class;
    const realSessionRes = await env.api(
      `/api/teacher/classes/${realClass.id}/sessions`,
      { method: 'POST', token: realTeacherToken, body: { rotationIntervalSeconds: 60 } }
    );
    const realSession = realSessionRes.json.session;

    // Login Demo Teacher & verify isolation from Real Students/Classes
    const demoTeacherLogin = await env.api('/api/auth/institution/login', {
      method: 'POST',
      body: { identifier: 'demo.teacher@averra.edu', password: 'Teacher@123' },
    });
    assert.equal(demoTeacherLogin.status, 200);
    assert.equal(demoTeacherLogin.json.user.role, ROLES.TEACHER);
    assert.equal(demoTeacherLogin.json.user.isDemo, true);
    const demoTeacherToken = demoTeacherLogin.json.token;

    // Demo Teacher must NOT have Admin access
    const demoTeacherAdminAttempt = await env.api('/api/admin/dashboard', {
      token: demoTeacherToken,
    });
    assert.equal(demoTeacherAdminAttempt.status, 403);

    const demoTeacherDash = await env.api('/api/teacher/dashboard', {
      token: demoTeacherToken,
    });
    assert.equal(demoTeacherDash.status, 200);
    assert.equal(demoTeacherDash.json.summary.totalClasses, 3);
    // Only Demo Student is counted in Demo Teacher sandbox (not Real Enrolled Student!)
    assert.equal(demoTeacherDash.json.summary.totalEnrolledStudents, 1);
    assert.ok(
      !demoTeacherDash.json.classes.some((c) => c.subjectName === 'Real Private Course')
    );

    // Login Demo Student via both Student ID & Email
    const demoStuIdLogin = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: { identifier: 'stu26a0001', password: 'Student@123' },
    });
    assert.equal(demoStuIdLogin.status, 200);

    const demoStuLogin = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: { identifier: 'stu26a0001@averra.edu', password: 'Student@123' },
    });
    assert.equal(demoStuLogin.status, 200);
    assert.equal(demoStuLogin.json.user.isDemo, true);
    const demoStuToken = demoStuLogin.json.token;

    // Demo Student dashboard shows sample 1/2 = 50% attendance & zero real institutional classes
    const demoStuDash = await env.api('/api/student/dashboard', {
      token: demoStuToken,
    });
    assert.equal(demoStuDash.status, 200);
    assert.equal(demoStuDash.json.classes.length, 3);
    assert.deepEqual(demoStuDash.json.attendanceSummary, {
      attended: 1,
      absent: 1,
      total: 2,
      percentage: 50,
    });
    assert.ok(
      !demoStuDash.json.classes.some((c) => c.subjectName === 'Real Private Course')
    );

    // Demo Student CANNOT mark attendance in a real institutional session
    const demoMarkReal = await env.api(
      `/api/student/attendance-sessions/${realSession.id}/mark`,
      {
        method: 'POST',
        token: demoStuToken,
        body: { code: realSession.currentCode },
      }
    );
    assert.equal(demoMarkReal.status, 403);

    // Real Student NEVER sees Demo Classes in their dashboard
    const realStuLogin = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: {
        identifier: realStudentRes.json.student.studentId,
        password: realStudentRes.json.initialPassword,
      },
    });
    const realStuDash = await env.api('/api/student/dashboard', {
      token: realStuLogin.json.token,
    });
    assert.equal(realStuDash.json.classes.length, 1);
    assert.equal(realStuDash.json.classes[0].subjectName, 'Real Private Course');

    // Demo Teacher mutates demo data -> reset restores clean demo fixtures without affecting real class/accounts
    await env.api('/api/teacher/classes', {
      method: 'POST',
      token: demoTeacherToken,
      body: { subjectName: 'Temporary Tester Class', topic: 'Temp' },
    });

    const resetResult = await ensureDemoEnvironment({
      store: env.store,
      attendance: env.attStore,
      demoConfig: getTestDemoConfig(),
      reset: true,
    });
    assert.equal(resetResult.fixtures.createdClasses, 3);

    const demoTeacherDashReset = await env.api('/api/teacher/dashboard', {
      token: demoTeacherToken,
    });
    // Wait: reset removed old demoTeacher UUID & recreated a fresh one, so old demoTeacherToken sub fails & new login works cleanly!
    assert.equal(demoTeacherDashReset.status, 401);

    const demoTeacherReLogin = await env.api('/api/auth/institution/login', {
      method: 'POST',
      body: { identifier: 'demo.teacher@averra.edu', password: 'Teacher@123' },
    });
    assert.equal(demoTeacherReLogin.status, 200);
    const cleanDash = await env.api('/api/teacher/dashboard', {
      token: demoTeacherReLogin.json.token,
    });
    assert.equal(cleanDash.json.summary.totalClasses, 3);

    // Real class & session are completely intact after demo reset
    const realClassCheck = await env.api(`/api/teacher/classes/${realClass.id}`, {
      token: realTeacherToken,
    });
    assert.equal(realClassCheck.status, 200);
  } finally {
    await env.close();
  }
});

test('Demo seed safely preserves conflicting non-demo institutional accounts without overwriting', async () => {
  const env = await setupDemoTestServer();
  try {
    const originalHash = await hashPassword('InstitutionalOriginal#99', 10);
    await env.store.createAccount(
      ROLES.STUDENT,
      createStudentRecord({
        name: 'Existing Institutional Student',
        studentId: 'stu26a0001',
        email: 'stu26a0001@averra.edu',
        passwordHash: originalHash,
        status: ACCOUNT_STATUS.ACTIVE,
        mustChangePassword: false,
      })
    );

    const result = await ensureDemoEnvironment({
      store: env.store,
      attendance: env.attStore,
      demoConfig: getTestDemoConfig(),
    });

    // Teacher seeded cleanly; conflicting Student skipped cleanly with explicit conflict reason
    assert.equal(result.teacher.created, true);
    assert.equal(result.student, null);
    assert.equal(result.conflicts.length, 1);
    assert.equal(result.conflicts[0].reason, 'INSTITUTIONAL_ACCOUNT_CONFLICT');

    // Original institutional student still logs in ONLY with their own password (NOT Student@123)
    const origLogin = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: { identifier: 'stu26a0001', password: 'InstitutionalOriginal#99' },
    });
    assert.equal(origLogin.status, 200);
    assert.equal(origLogin.json.user.name, 'Existing Institutional Student');

    const demoAttemptOnOrig = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: { identifier: 'stu26a0001', password: 'Student@123' },
    });
    assert.equal(demoAttemptOnOrig.status, 401);
  } finally {
    await env.close();
  }
});
