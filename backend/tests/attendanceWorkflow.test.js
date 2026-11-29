const assert = require('node:assert/strict');
const fs = require('fs/promises');
const http = require('http');
const os = require('os');
const path = require('path');
const test = require('node:test');

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'attendance-workflow-test-secret-32-chars-min';

const { createApp } = require('../src/app');
const { createAuthMiddleware } = require('../src/middleware/authMiddleware');
const { createAdminRouter } = require('../src/routes/adminRoutes');
const { createAuthRouter } = require('../src/routes/authRoutes');
const { createStudentRouter } = require('../src/routes/studentRoutes');
const { createTeacherRouter } = require('../src/routes/teacherRoutes');
const { ensureInitialAdmin } = require('../src/services/adminBootstrapService');
const { createAdminService } = require('../src/services/adminService');
const { createAuthService } = require('../src/services/authService');
const { createStudentImportService } = require('../src/services/studentImportService');
const { createStudentService } = require('../src/services/studentService');
const { createTeacherService } = require('../src/services/teacherService');
const { createAccountStore } = require('../src/storage/accountStore');
const { createAttendanceStore } = require('../src/storage/attendanceStore');
const { createTokenRevocationStore } = require('../src/storage/tokenRevocationStore');

async function startServerHarness(existingDir = null) {
  const tmpDir = existingDir || (await fs.mkdtemp(path.join(os.tmpdir(), 'averra-att-')));
  const accountsPath = path.join(tmpDir, 'accounts.json');
  const attendancePath = path.join(tmpDir, 'attendance.json');
  const revocationPath = path.join(tmpDir, 'revoked.json');

  const store = createAccountStore(accountsPath);
  const attStore = createAttendanceStore(attendancePath);
  const revocationStore = createTokenRevocationStore(revocationPath);

  await store.init();
  await attStore.init();

  await ensureInitialAdmin({
    store,
    adminConfig: {
      name: 'Averra Super Admin',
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
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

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
    return { status: res.status, headers: res.headers, json, text };
  }

  return {
    tmpDir,
    api,
    store,
    attStore,
    async close({ removeDir = true } = {}) {
      await new Promise((resolve) => server.close(resolve));
      if (removeDir) {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    },
  };
}

test('Admin settings profile update, password change, token revocation, and complete Attendance workflow persist across restarts', async () => {
  const env = await startServerHarness();
  try {
    // 1. Admin logs in, reads settings, updates profile, changes password
    const adminLogin = await env.api('/api/auth/admin/login', {
      method: 'POST',
      body: { identifier: 'ADM-001', password: 'AdminSecretPassword#1' },
    });
    assert.equal(adminLogin.status, 200);
    const oldAdminToken = adminLogin.json.token;

    const settingsRes = await env.api('/api/admin/settings', { token: oldAdminToken });
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.json.policy.institutionDomain, 'averra.edu');

    const profileRes = await env.api('/api/admin/profile', {
      method: 'PATCH',
      token: oldAdminToken,
      body: { name: 'Dr. Nina Kulkarni', email: 'nina.admin@averra.edu' },
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.json.admin.name, 'Dr. Nina Kulkarni');

    const adminPwRes = await env.api('/api/auth/change-password', {
      method: 'POST',
      token: oldAdminToken,
      body: {
        currentPassword: 'AdminSecretPassword#1',
        newPassword: 'UpdatedAdmin#2026',
      },
    });
    assert.equal(adminPwRes.status, 200);
    const newAdminToken = adminPwRes.json.token;

    // Old token must now be revoked
    const revokedCheck = await env.api('/api/admin/dashboard', { token: oldAdminToken });
    assert.equal(revokedCheck.status, 401);

    // Create 2 Teachers and 3 Students
    const t1Res = await env.api('/api/admin/teachers', {
      method: 'POST',
      token: newAdminToken,
      body: {
        name: 'Prof. Arjun Nair',
        teacherId: 'TCH-501',
        email: 'arjun.nair@averra.edu',
        password: 'TeacherPass#501',
      },
    });
    assert.equal(t1Res.status, 201);

    const t2Res = await env.api('/api/admin/teachers', {
      method: 'POST',
      token: newAdminToken,
      body: {
        name: 'Prof. Clara Diaz',
        teacherId: 'TCH-502',
        email: 'clara.diaz@averra.edu',
        password: 'TeacherPass#502',
      },
    });
    assert.equal(t2Res.status, 201);

    const students = [];
    for (const fullName of ['Riya Kapoor', 'Kabir Sethi', 'Meera Rao']) {
      const sRes = await env.api('/api/admin/students', {
        method: 'POST',
        token: newAdminToken,
        body: { name: fullName },
      });
      assert.equal(sRes.status, 201);
      students.push(sRes.json);
    }

    // 2. Teacher 1 creates class XYZ with ONLY subjectName & topic (no join code)
    const t1Login = await env.api('/api/auth/teacher/login', {
      method: 'POST',
      body: { identifier: 'TCH-501', password: 'TeacherPass#501' },
    });
    const t2Login = await env.api('/api/auth/teacher/login', {
      method: 'POST',
      body: { identifier: 'TCH-502', password: 'TeacherPass#502' },
    });
    const t1Token = t1Login.json.token;
    const t2Token = t2Login.json.token;

    const createXyz = await env.api('/api/teacher/classes', {
      method: 'POST',
      token: t1Token,
      body: {
        subjectName: 'XYZ',
        topic: 'Dynamic Programming & Graphs',
      },
    });
    assert.equal(createXyz.status, 201);
    const xyzClass = createXyz.json.class;
    assert.equal(xyzClass.subjectName, 'XYZ');
    assert.equal(xyzClass.topic, 'Dynamic Programming & Graphs');
    assert.equal(xyzClass.joinCode, undefined);

    // Other teacher cannot access or mutate Teacher 1's class
    const crossTeacherRead = await env.api(`/api/teacher/classes/${xyzClass.id}`, {
      token: t2Token,
    });
    assert.equal(crossTeacherRead.status, 403);

    // 3. Students log in -> XYZ is automatically visible without joining
    const s1Login = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: {
        identifier: students[0].student.studentId,
        password: students[0].initialPassword,
      },
    });
    const s2Login = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: {
        identifier: students[1].student.studentId,
        password: students[1].initialPassword,
      },
    });
    const s3Login = await env.api('/api/auth/student/login', {
      method: 'POST',
      body: {
        identifier: students[2].student.studentId,
        password: students[2].initialPassword,
      },
    });
    const s1Token = s1Login.json.token;
    const s2Token = s2Login.json.token;
    const s3Token = s3Login.json.token;

    const s1Classes = await env.api('/api/student/classes', { token: s1Token });
    assert.equal(s1Classes.status, 200);
    assert.equal(s1Classes.json.classes.length, 1);
    assert.equal(s1Classes.json.classes[0].subjectName, 'XYZ');

    const s3Details = await env.api(`/api/student/classes/${xyzClass.id}`, {
      token: s3Token,
    });
    assert.equal(s3Details.status, 200);

    // 4. Teacher starts attendance session in XYZ with 2-second code rotation
    const startSession = await env.api(
      `/api/teacher/classes/${xyzClass.id}/sessions`,
      {
        method: 'POST',
        token: t1Token,
        body: { rotationIntervalSeconds: 2 },
      }
    );
    assert.equal(startSession.status, 201);
    const session1 = startSession.json.session;
    const initialCode = session1.currentCode;
    assert.match(initialCode, /^\d{6}$/);

    // Duplicate concurrent active session for the same class blocked
    const dupSession = await env.api(
      `/api/teacher/classes/${xyzClass.id}/sessions`,
      {
        method: 'POST',
        token: t1Token,
        body: { rotationIntervalSeconds: 2 },
      }
    );
    assert.equal(dupSession.status, 409);

    // All students see active session automatically without exposing secret currentCode
    const s2Active = await env.api('/api/student/attendance-sessions/active', {
      token: s2Token,
    });
    assert.equal(s2Active.status, 200);
    assert.equal(s2Active.json.sessions.length, 1);
    assert.equal(s2Active.json.sessions[0].currentCode, undefined);
    assert.equal(s2Active.json.sessions[0].alreadyMarked, false);

    // Wrong code fails clearly
    const wrongMark = await env.api(
      `/api/student/attendance-sessions/${session1.id}/mark`,
      {
        method: 'POST',
        token: s1Token,
        body: { code: '000000' === initialCode ? '111111' : '000000' },
      }
    );
    assert.equal(wrongMark.status, 400);
    assert.equal(wrongMark.json.error.code, 'INVALID_ATTENDANCE_CODE');

    // Student 1 marks with active code -> succeeds; duplicate mark blocked
    const mark1 = await env.api(
      `/api/student/attendance-sessions/${session1.id}/mark`,
      {
        method: 'POST',
        token: s1Token,
        body: { code: initialCode },
      }
    );
    assert.equal(mark1.status, 201);
    const dupMark1 = await env.api(
      `/api/student/attendance-sessions/${session1.id}/mark`,
      {
        method: 'POST',
        token: s1Token,
        body: { code: initialCode },
      }
    );
    assert.equal(dupMark1.status, 409);

    // Wait 2.1s for code expiration & automatic rotation, verify old code rejected as expired
    await new Promise((r) => setTimeout(r, 2100));

    const expiredAttempt = await env.api(
      `/api/student/attendance-sessions/${session1.id}/mark`,
      {
        method: 'POST',
        token: s2Token,
        body: { code: initialCode },
      }
    );
    assert.equal(expiredAttempt.status, 400);
    assert.equal(expiredAttempt.json.error.code, 'ATTENDANCE_CODE_EXPIRED');

    // While XYZ session is missed by Student 2, verify Student 2 already shows 0/1 (0%)
    const s2AfterMissedXyz = await env.api('/api/student/dashboard', {
      token: s2Token,
    });
    assert.deepEqual(s2AfterMissedXyz.json.attendanceSummary, {
      attended: 0,
      absent: 1,
      total: 1,
      percentage: 0,
    });

    // Teacher ends XYZ Session 1 -> Student 2 & Student 3 are materialized Absent
    const sessionCheck = await env.api(
      `/api/teacher/attendance-sessions/${session1.id}`,
      { token: t1Token }
    );
    assert.equal(sessionCheck.status, 200);
    assert.notEqual(sessionCheck.json.session.currentCode, initialCode);
    assert.equal(sessionCheck.json.presentStudents.length, 1);

    const endRes = await env.api(
      `/api/teacher/attendance-sessions/${session1.id}/end`,
      { method: 'POST', token: t1Token }
    );
    assert.equal(endRes.status, 200);
    assert.equal(endRes.json.session.status, 'ended');
    assert.equal(endRes.json.presentStudents.length, 1);
    assert.equal(endRes.json.absentStudents.length, 2);

    // Submissions after session end are rejected
    const afterEndAttempt = await env.api(
      `/api/student/attendance-sessions/${session1.id}/mark`,
      {
        method: 'POST',
        token: s2Token,
        body: { code: sessionCheck.json.session.currentCode },
      }
    );
    assert.equal(afterEndAttempt.status, 400);
    assert.equal(afterEndAttempt.json.error.code, 'SESSION_ENDED');

    // 5. Create second class TEST with 1 session; Student 2 attends TEST -> overall MUST be 1/2 = 50% (not 1/1 = 100%)
    const createTest = await env.api('/api/teacher/classes', {
      method: 'POST',
      token: t1Token,
      body: { subjectName: 'TEST', topic: 'Complexity Analysis' },
    });
    assert.equal(createTest.status, 201);
    const testClass = createTest.json.class;

    const startTestSess = await env.api(
      `/api/teacher/classes/${testClass.id}/sessions`,
      {
        method: 'POST',
        token: t1Token,
        body: { rotationIntervalSeconds: 60 },
      }
    );
    const session2 = startTestSess.json.session;

    await env.api(`/api/student/attendance-sessions/${session2.id}/mark`, {
      method: 'POST',
      token: s2Token,
      body: { code: session2.currentCode },
    });

    // Check BEFORE ending session 2: Student 2 already has TEST 1/1 (100%), XYZ 0/1 (0%), Overall 1/2 (50%)!
    const s2HistLive = await env.api('/api/student/attendance', { token: s2Token });
    assert.equal(s2HistLive.status, 200);
    assert.deepEqual(s2HistLive.json.overall, {
      attended: 1,
      absent: 1,
      total: 2,
      percentage: 50,
    });
    const xyzBreakdown = s2HistLive.json.classBreakdown.find(
      (c) => c.subjectName === 'XYZ'
    );
    const testBreakdown = s2HistLive.json.classBreakdown.find(
      (c) => c.subjectName === 'TEST'
    );
    assert.equal(xyzBreakdown.attended, 0);
    assert.equal(xyzBreakdown.total, 1);
    assert.equal(xyzBreakdown.percentage, 0);
    assert.equal(testBreakdown.attended, 1);
    assert.equal(testBreakdown.total, 1);
    assert.equal(testBreakdown.percentage, 100);

    await env.api(`/api/teacher/attendance-sessions/${session2.id}/end`, {
      method: 'POST',
      token: t1Token,
    });

    // After ending TEST session too, overall remains 1/2 = 50%
    const s2HistBefore = await env.api('/api/student/attendance', { token: s2Token });
    assert.equal(s2HistBefore.status, 200);
    assert.deepEqual(s2HistBefore.json.overall, {
      attended: 1,
      absent: 1,
      total: 2,
      percentage: 50,
    });

    // 6. Teacher corrects Student 2's XYZ Session 1 record with audit trail -> XYZ 1/1 & Overall 2/2 (100%)
    const correctRes = await env.api(
      `/api/teacher/attendance-sessions/${session1.id}/records/${students[1].student.id}`,
      {
        method: 'PATCH',
        token: t1Token,
        body: { status: 'present', reason: 'Verified medical duty slip' },
      }
    );
    assert.equal(correctRes.status, 200);
    assert.equal(correctRes.json.correctedRecord.previousStatus, 'absent');
    assert.equal(correctRes.json.correctedRecord.correctedByName, 'Prof. Arjun Nair');
    assert.equal(
      correctRes.json.correctedRecord.correctionNote,
      'Verified medical duty slip'
    );

    // Verify class analytics report JSON + CSV (XYZ has 3 active students, S1 + S2 present = 2/3 = 66.7%)
    const reportJson = await env.api(`/api/teacher/classes/${xyzClass.id}/reports`, {
      token: t1Token,
    });
    assert.equal(reportJson.status, 200);
    assert.equal(reportJson.json.summary.totalStudents, 3);
    assert.equal(reportJson.json.summary.overallPercentage, 66.7);
    assert.equal(reportJson.json.studentReports.length, 3);

    const reportCsv = await env.api(
      `/api/teacher/classes/${xyzClass.id}/reports?format=csv`,
      { token: t1Token }
    );
    assert.equal(reportCsv.status, 200);
    assert.ok(reportCsv.text.includes('XYZ'));
    assert.ok(reportCsv.text.includes('Kabir Sethi'));
    assert.ok(reportCsv.text.includes('100%'));

    // Notifications stored and markable as read
    const s2Notes = await env.api('/api/student/notifications', { token: s2Token });
    assert.equal(s2Notes.status, 200);
    assert.ok(s2Notes.json.unreadCount >= 1);
    const readRes = await env.api('/api/student/notifications/read', {
      method: 'POST',
      token: s2Token,
      body: {},
    });
    assert.equal(readRes.status, 200);
    const s2NotesAfter = await env.api('/api/student/notifications', { token: s2Token });
    assert.equal(s2NotesAfter.json.unreadCount, 0);

    // 7. Backend restart persistence check using the SAME tmpDir
    const savedDir = env.tmpDir;
    await env.close({ removeDir: false });
    const restarted = await startServerHarness(savedDir);
    try {
      const s2LoginAgain = await restarted.api('/api/auth/student/login', {
        method: 'POST',
        body: {
          identifier: students[1].student.studentId,
          password: students[1].initialPassword,
        },
      });
      assert.equal(s2LoginAgain.status, 200);
      const persistedDash = await restarted.api('/api/student/dashboard', {
        token: s2LoginAgain.json.token,
      });
      assert.equal(persistedDash.status, 200);
      assert.equal(persistedDash.json.attendanceSummary.percentage, 100);
      assert.equal(persistedDash.json.classes.length, 2);

      const t1LoginAgain = await restarted.api('/api/auth/teacher/login', {
        method: 'POST',
        body: { identifier: 'TCH-501', password: 'TeacherPass#501' },
      });

      const archiveCls = await restarted.api(`/api/teacher/classes/${xyzClass.id}`, {
        method: 'PATCH',
        token: t1LoginAgain.json.token,
        body: { status: 'archived' },
      });
      assert.equal(archiveCls.status, 200);
      assert.equal(archiveCls.json.class.status, 'archived');

      const delCls = await restarted.api(`/api/teacher/classes/${xyzClass.id}`, {
        method: 'DELETE',
        token: t1LoginAgain.json.token,
      });
      assert.equal(delCls.status, 200);
    } finally {
      await restarted.close({ removeDir: true });
    }
  } catch (err) {
    await env.close({ removeDir: true }).catch(() => {});
    throw err;
  }
});
