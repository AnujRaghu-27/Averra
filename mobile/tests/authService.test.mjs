import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { zipSync, zlibSync, strToU8 } from 'fflate';

import { ApiError, createAuthService } from '../src/services/createAuthService.js';
import { createMemoryAsyncStorage } from '../src/services/local/asyncStorageClient.js';

const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');

function createHarness({
  adminConfig = {
    name: 'Averra Admin',
    adminId: 'ADM-001',
    email: 'admin@averra.edu',
    password: 'AdminPassword#2026',
  },
  demoEnabled = false,
} = {}) {
  const backingMap = new Map();
  let currentNowMs = Date.parse('2026-11-30T10:00:00.000Z');
  const advanceTimeMs = (ms) => {
    currentNowMs += ms;
  };
  const makeClient = () =>
    createAuthService({
      storage: createMemoryAsyncStorage(backingMap),
      nowFn: () => currentNowMs,
      adminConfig,
      demoConfig: {
        enabled: demoEnabled,
        teacher: {
          name: 'Demo Teacher',
          teacherId: 'DEMO-TCH-001',
          email: 'demo.teacher@averra.edu',
          password: 'Teacher@123',
        },
        student: {
          name: 'Demo Student',
          studentId: 'stu26a0001',
          email: 'stu26a0001@averra.edu',
          password: 'Student@123',
        },
      },
    });

  return {
    backingMap,
    client: makeClient(),
    reopenApp: makeClient,
    advanceTimeMs,
  };
}

function buildMinimalDocxBytes(paragraphs = []) {
  const pXml = paragraphs
    .map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`)
    .join('');
  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${pXml}</w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'
    ),
    'word/document.xml': strToU8(docXml),
  });
}

function buildMinimalPdfBytes(lines = []) {
  const streamText = `BT\n/F1 12 Tf\n72 720 Td\n${lines
    .map((line) => `(${line.replace(/[()\\]/g, '\\$&')}) Tj T*`)
    .join('\n')}\nET`;
  const compressed = zlibSync(strToU8(streamText));
  const prefix =
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n' +
    `2 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`;
  const suffix = '\nendstream\nendobj\n%%EOF';
  const preBytes = strToU8(prefix);
  const sufBytes = strToU8(suffix);
  const out = new Uint8Array(preBytes.length + compressed.length + sufBytes.length);
  out.set(preBytes, 0);
  out.set(compressed, preBytes.length);
  out.set(sufBytes, preBytes.length + compressed.length);
  return out;
}

test('Local Institution Login enforces Admin/Teacher roles, status blocking, token revocation, and offline restart persistence', async () => {
  const { client, reopenApp, backingMap } = createHarness();

  // Admin logs in via ID and email locally without any server
  const adminById = await client.loginInstitution({
    identifier: 'adm-001',
    password: 'AdminPassword#2026',
  });
  assert.equal(adminById.user.role, 'admin');
  assert.equal(adminById.requiresPasswordChange, false);
  assert.equal('passwordHash' in adminById.user, false);

  const adminByEmail = await client.loginInstitution({
    identifier: 'admin@averra.edu',
    password: 'AdminPassword#2026',
  });
  assert.equal(adminByEmail.user.adminId, 'ADM-001');

  // Create active and inactive Teachers locally
  const activeTeacherCreated = await client.createAdminTeacher(adminById.token, {
    name: 'Dr. Elena Rostova',
    teacherId: 'TCH-101',
    email: 'elena.rostova@averra.edu',
    password: 'InitialTemp#101',
  });
  assert.equal(activeTeacherCreated.teacher.teacherId, 'TCH-101');

  const inactiveTeacherCreated = await client.createAdminTeacher(adminById.token, {
    name: 'Inactive Teacher',
    teacherId: 'TCH-102',
    email: 'inactive.teacher@averra.edu',
    password: 'InactivePass#102',
  });
  await client.deactivateAdminTeacher(adminById.token, inactiveTeacherCreated.teacher.id);

  // Confirm raw AsyncStorage values never store plain text passwords
  const rawAccountsJson = backingMap.get('@averra/v1/accounts');
  assert.ok(rawAccountsJson);
  assert.equal(rawAccountsJson.includes('InitialTemp#101'), false);
  assert.equal(rawAccountsJson.includes('AdminPassword#2026'), false);

  // First-time Teacher login succeeds directly to Teacher Dashboard
  const teacherLogin = await client.loginInstitution({
    identifier: 'tch-101',
    password: 'InitialTemp#101',
  });
  assert.equal(teacherLogin.user.role, 'teacher');
  const teacherDash = await client.fetchTeacherDashboard(teacherLogin.token);
  assert.equal(teacherDash.teacher.teacherId, 'TCH-101');

  // Inactive Teacher is blocked cleanly
  await assert.rejects(
    () =>
      client.loginInstitution({
        identifier: 'TCH-102',
        password: 'InactivePass#102',
      }),
    (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
  );

  // Teacher cannot call Admin endpoints
  await assert.rejects(
    () => client.fetchAdminDashboard(teacherLogin.token),
    (err) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN'
  );

  // Simulate app reopen (fresh service instance backed by same AsyncStorage map)
  const reopened = reopenApp();
  const changed = await reopened.changePassword({
    token: teacherLogin.token,
    currentPassword: 'InitialTemp#101',
    newPassword: 'TeacherUpdated#2026',
  });
  assert.equal(changed.user.mustChangePassword, false);

  // Old token is revoked cleanly even across app restarts
  const reopenedAgain = reopenApp();
  await assert.rejects(
    () => reopenedAgain.fetchTeacherDashboard(teacherLogin.token),
    (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
  );

  const reLogin = await reopenedAgain.loginInstitution({
    identifier: 'elena.rostova@averra.edu',
    password: 'TeacherUpdated#2026',
  });
  assert.equal(reLogin.user.teacherId, 'TCH-101');

  await reopenedAgain.logout(reLogin.token);
  await assert.rejects(
    () => reopenedAgain.fetchTeacherDashboard(reLogin.token),
    (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
  );
});

test('Local Student management generates sequential stu26a0001@averra.edu IDs, resets passwords, handles Bulk Import (CSV/DOCX/PDF), and isolates roles', async () => {
  const { client, reopenApp } = createHarness();
  const admin = await client.loginInstitution({
    identifier: 'ADM-001',
    password: 'AdminPassword#2026',
  });

  // 1. Sequential student creation + series rollover check
  const diya = await client.createAdminStudent(admin.token, {
    name: 'Diya Sharma',
    year: '26',
    series: 'a',
  });
  assert.equal(diya.student.studentId, 'stu26a0001');
  assert.equal(diya.student.email, 'stu26a0001@averra.edu');
  assert.equal(diya.initialPassword, 'stu26a0001');

  // Cannot log in as Student through Institution Login
  await assert.rejects(
    () =>
      client.loginInstitution({
        identifier: 'stu26a0001',
        password: 'stu26a0001',
      }),
    (err) => err instanceof ApiError && err.status === 401
  );

  const studentLogin = await client.loginStudent({
    identifier: 'stu26a0001',
    password: 'stu26a0001',
  });
  assert.equal(studentLogin.user.role, 'student');
  const studentDash = await client.fetchStudentDashboard(studentLogin.token);
  assert.equal(studentDash.student.studentId, 'stu26a0001');

  // Cross-role isolation
  await assert.rejects(
    () => client.fetchAdminDashboard(studentLogin.token),
    (err) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => client.fetchStudentDashboard(admin.token),
    (err) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN'
  );

  // Deactivate + Reactivate + Auto password reset
  await client.deactivateAdminStudent(admin.token, diya.student.id);
  await assert.rejects(
    () => client.fetchStudentDashboard(studentLogin.token),
    (err) => err instanceof ApiError && err.status === 403 && err.code === 'ACCOUNT_INACTIVE'
  );
  await client.activateAdminStudent(admin.token, diya.student.id);
  const reset = await client.resetAdminStudentPassword(admin.token, diya.student.id);
  assert.equal(reset.initialPassword, 'stu26a0001');

  // 2. Bulk Import: CSV with valid, duplicate, and invalid rows
  const csvResult = await client.extractBulkStudentImport(admin.token, {
    name: 'students.csv',
    mimeType: 'text/csv',
    text: 'Full Name\nAarav Patel\nDiya Sharma\n1234\nMeera Nair\nMeera Nair\n',
  });
  assert.equal(csvResult.summary.validCount, 2);
  assert.equal(csvResult.summary.duplicateCount, 2);
  assert.equal(csvResult.summary.invalidCount, 1);

  const commitRes = await client.commitBulkStudentImport(admin.token, {
    records: csvResult.records,
    idempotencyKey: 'batch-1',
  });
  assert.equal(commitRes.summary.importedCount, 2);
  assert.equal(commitRes.successful[0].studentId, 'stu26a0002');
  assert.equal(commitRes.successful[1].studentId, 'stu26a0003');

  // Idempotent commit returns identical response without duplicating accounts
  const repeatCommit = await client.commitBulkStudentImport(admin.token, {
    records: csvResult.records,
    idempotencyKey: 'batch-1',
  });
  assert.equal(repeatCommit.summary.importedCount, 2);

  // Temporary CSV report download + cleanup
  const csvReport = await client.downloadBulkImportReport(admin.token, commitRes.reportId);
  assert.match(csvReport.text, /Aarav Patel,stu26a0002,stu26a0002@averra\.edu,stu26a0002,Success/);
  await client.clearBulkImportReport(admin.token, commitRes.reportId);
  await assert.rejects(
    () => client.downloadBulkImportReport(admin.token, commitRes.reportId),
    (err) => err instanceof ApiError && err.status === 404
  );

  // 3. Bulk Import: pure-JS DOCX & text PDF support + corrupted/scanned guards
  const docxRes = await client.extractBulkStudentImport(admin.token, {
    name: 'roster.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: buildMinimalDocxBytes(['Full Name', 'Rohan Kulkarni']),
  });
  assert.equal(docxRes.extractMethod, 'docx-text');
  assert.equal(docxRes.summary.validCount, 1);
  assert.equal(docxRes.records[0].name, 'Rohan Kulkarni');

  const pdfRes = await client.extractBulkStudentImport(admin.token, {
    name: 'roster.pdf',
    mimeType: 'application/pdf',
    bytes: buildMinimalPdfBytes(['Student Full Name', 'Ishaan Verma']),
  });
  assert.equal(pdfRes.extractMethod, 'pdf-text');
  assert.equal(pdfRes.summary.validCount, 1);
  assert.equal(pdfRes.records[0].name, 'Ishaan Verma');

  // Reject executable masquerading as CSV and scanned image PDF without OCR
  await assert.rejects(
    () =>
      client.extractBulkStudentImport(admin.token, {
        name: 'bad.csv',
        bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]),
      }),
    (err) => err instanceof ApiError && err.code === 'UNSUPPORTED_FILE_TYPE'
  );
  await assert.rejects(
    () =>
      client.extractBulkStudentImport(admin.token, {
        name: 'scan.pdf',
        bytes: strToU8('%PDF-1.4\n1 0 obj << /Subtype /Image >> stream\nabc\nendstream\n%%EOF'),
      }),
    (err) => err instanceof ApiError && err.code === 'OCR_UNAVAILABLE_ON_DEVICE'
  );

  // Verify pagination and Admin settings after simulated restart
  const reopened = reopenApp();
  const dir = await reopened.fetchAdminStudents(admin.token, { page: 1, limit: 2 });
  assert.equal(dir.summary.total, 3);
  assert.equal(dir.students.length, 2);
  assert.equal(dir.pagination.hasMore, true);

  const settings = await reopened.fetchAdminSettings(admin.token);
  assert.equal(settings.policy.sessionStorageMode, 'async-storage');
  assert.equal(settings.policy.nextStudentIdPreview, 'stu26a0004');
});

test('Offline Admin Settings, Teacher Class/OTP Sessions/Corrections/Reports, Student Analytics, and Restart Persistence work end-to-end', async () => {
  const { client, reopenApp, advanceTimeMs } = createHarness();
  const admin = await client.loginInstitution({
    identifier: 'ADM-001',
    password: 'AdminPassword#2026',
  });

  // Update Admin profile + change password
  const updatedProfile = await client.updateAdminProfile(admin.token, {
    name: 'Lead Administrator',
    email: 'lead.admin@averra.edu',
  });
  assert.equal(updatedProfile.admin.name, 'Lead Administrator');

  await client.createAdminTeacher(admin.token, {
    name: 'Prof. Kabir Verma',
    teacherId: 'TCH-301',
    email: 'kabir.verma@averra.edu',
    password: 'TeacherPass#301',
  });
  const stu = await client.createAdminStudent(admin.token, {
    name: 'Ananya Rao',
    year: '26',
    series: 'a',
  });

  const teacher = await client.loginInstitution({
    identifier: 'TCH-301',
    password: 'TeacherPass#301',
  });
  const student = await client.loginStudent({
    identifier: stu.student.studentId,
    password: stu.initialPassword,
  });

  // Teacher creates simplified class (Subject + Topic), Student automatically sees it with zero join codes
  const clsXyz = await client.createTeacherClass(teacher.token, {
    subjectName: 'XYZ',
    topic: 'Introduction to Signals',
  });
  const clsTest = await client.createTeacherClass(teacher.token, {
    subjectName: 'TEST',
    topic: 'State Machines',
  });
  assert.equal('joinCode' in clsXyz.class, false);

  const studentClasses = await client.fetchStudentClasses(student.token);
  assert.equal(studentClasses.classes.length, 2);

  // Start and end XYZ without Student marking -> 0/1 = 0%
  const xyzSess = await client.startTeacherAttendanceSession(teacher.token, clsXyz.class.id, {
    rotationIntervalSeconds: 20,
  });
  assert.match(xyzSess.session.currentCode, /^\d{6}$/);
  await client.endTeacherAttendanceSession(teacher.token, xyzSess.session.id);

  const afterMissedDash = await client.fetchStudentDashboard(student.token);
  assert.equal(afterMissedDash.attendanceSummary.attended, 0);
  assert.equal(afterMissedDash.attendanceSummary.total, 1);
  assert.equal(afterMissedDash.attendanceSummary.percentage, 0);

  // Start TEST session, advance time past rotation expiry -> old code expires, new live code marks Present -> 1/2 = 50%
  const testSess = await client.startTeacherAttendanceSession(teacher.token, clsTest.class.id, {
    rotationIntervalSeconds: 10,
  });
  const firstCode = testSess.session.currentCode;
  advanceTimeMs(11000);

  await assert.rejects(
    () =>
      client.markStudentAttendance(student.token, testSess.session.id, {
        code: firstCode,
      }),
    (err) => err instanceof ApiError && err.code === 'ATTENDANCE_CODE_EXPIRED'
  );

  const refreshedSess = await client.fetchTeacherSessionDetails(
    teacher.token,
    testSess.session.id
  );
  assert.notEqual(refreshedSess.session.currentCode, firstCode);

  const marked = await client.markStudentAttendance(student.token, testSess.session.id, {
    code: refreshedSess.session.currentCode,
  });
  assert.equal(marked.record.status, 'present');

  // Duplicate marking rejected
  await assert.rejects(
    () =>
      client.markStudentAttendance(student.token, testSess.session.id, {
        code: refreshedSess.session.currentCode,
      }),
    (err) => err instanceof ApiError && err.status === 409 && err.code === 'ALREADY_MARKED'
  );

  await client.endTeacherAttendanceSession(teacher.token, testSess.session.id);

  // Verify 1/2 = 50% survives simulated app close/reopen
  const reopened = reopenApp();
  const dashReopened = await reopened.fetchStudentDashboard(student.token);
  assert.equal(dashReopened.attendanceSummary.attended, 1);
  assert.equal(dashReopened.attendanceSummary.absent, 1);
  assert.equal(dashReopened.attendanceSummary.total, 2);
  assert.equal(dashReopened.attendanceSummary.percentage, 50);

  // Teacher corrects missed XYZ session to Present -> 2/2 = 100% + CSV report check
  await reopened.correctTeacherAttendanceRecord(
    teacher.token,
    xyzSess.session.id,
    stu.student.id,
    { status: 'present', reason: 'Verified lab roster' }
  );
  const history = await reopened.fetchStudentAttendanceHistory(student.token, {
    status: 'present',
  });
  assert.equal(history.overall.percentage, 100);
  assert.equal(history.records.length, 2);

  const csvReport = await reopened.downloadTeacherClassReportCsv(teacher.token, clsXyz.class.id);
  assert.match(csvReport.text, /Ananya Rao/);
  assert.match(csvReport.text, /100%/);
});

test('Local Demo Teacher & Student sandbox isolates demo data, preserves institutional conflicts, and resets safely', async () => {
  // 1. Clean local environment with demo enabled
  const clean = createHarness({ demoEnabled: true });
  const adminLogin = await clean.client.loginInstitution({
    identifier: 'ADM-001',
    password: 'AdminPassword#2026',
  });

  // Admin dashboard excludes Demo Teacher and Demo Student from institutional counts
  const adminDash = await clean.client.fetchAdminDashboard(adminLogin.token);
  assert.equal(adminDash.overview.totalTeachers, 0);
  assert.equal(adminDash.overview.totalStudents, 0);

  const demoTeacher = await clean.client.loginInstitution({
    identifier: 'demo.teacher@averra.edu',
    password: 'Teacher@123',
  });
  assert.equal(demoTeacher.user.isDemo, true);

  const demoStudent = await clean.client.loginStudent({
    identifier: 'stu26a0001',
    password: 'Student@123',
  });
  assert.equal(demoStudent.user.isDemo, true);

  const teacherDash = await clean.client.fetchTeacherDashboard(demoTeacher.token);
  assert.equal(teacherDash.classes.length, 3);
  const studentDash = await clean.client.fetchStudentDashboard(demoStudent.token);
  assert.equal(studentDash.attendanceSummary.attended, 1);
  assert.equal(studentDash.attendanceSummary.total, 2);
  assert.equal(studentDash.attendanceSummary.percentage, 50);

  // Institutional teacher cannot see demo classes
  await clean.client.createAdminTeacher(adminLogin.token, {
    name: 'Real Teacher',
    teacherId: 'TCH-REAL-1',
    email: 'real.teacher@averra.edu',
    password: 'RealPassword#1',
  });
  const realTeacher = await clean.client.loginInstitution({
    identifier: 'TCH-REAL-1',
    password: 'RealPassword#1',
  });
  const realTeacherDash = await clean.client.fetchTeacherDashboard(realTeacher.token);
  assert.equal(realTeacherDash.classes.length, 0);

  // Create extra demo class, then reset demo data -> restores clean 3 demo classes without touching real accounts
  await clean.client.createTeacherClass(demoTeacher.token, {
    subjectName: 'Temporary Demo Class',
    topic: 'Transient',
  });
  await clean.client.resetDemoData(adminLogin.token);

  const demoTeacherAfterReset = await clean.client.loginInstitution({
    identifier: 'demo.teacher@averra.edu',
    password: 'Teacher@123',
  });
  const dashAfterReset = await clean.client.fetchTeacherDashboard(demoTeacherAfterReset.token);
  assert.equal(dashAfterReset.classes.length, 3);
  const realTeachersDir = await clean.client.fetchAdminTeachers(adminLogin.token);
  assert.equal(realTeachersDir.teachers.length, 1);

  // 2. Conflict preservation: existing institutional stu26a0001 is NEVER overwritten by demo bootstrap
  const conflictHarness = createHarness({ demoEnabled: false });
  const cAdmin = await conflictHarness.client.loginInstitution({
    identifier: 'ADM-001',
    password: 'AdminPassword#2026',
  });
  const existingRealStu = await conflictHarness.client.createAdminStudent(cAdmin.token, {
    name: 'Existing Institutional Student',
    year: '26',
    series: 'a',
  });
  assert.equal(existingRealStu.student.studentId, 'stu26a0001');

  const restartedWithDemo = createAuthService({
    storage: createMemoryAsyncStorage(conflictHarness.backingMap),
    demoConfig: {
      enabled: true,
      teacher: {
        name: 'Demo Teacher',
        teacherId: 'DEMO-TCH-001',
        email: 'demo.teacher@averra.edu',
        password: 'Teacher@123',
      },
      student: {
        name: 'Demo Student',
        studentId: 'stu26a0001',
        email: 'stu26a0001@averra.edu',
        password: 'Student@123',
      },
    },
  });

  // Institutional stu26a0001 retains original password and non-demo status
  const realStuLogin = await restartedWithDemo.loginStudent({
    identifier: 'stu26a0001',
    password: 'stu26a0001',
  });
  assert.equal(Boolean(realStuLogin.user.isDemo), false);
});

test('Offline mobile routes, Demo UI cards, and service layer contain zero backend URLs or placeholders', async () => {
  const screenPaths = [
    'src/app/index.js',
    'src/app/institution-login.js',
    'src/app/student-login.js',
    'src/app/change-password.js',
    'src/app/admin-portal/dashboard.js',
    'src/app/admin-portal/teachers.js',
    'src/app/admin-portal/teacher-details.js',
    'src/app/admin-portal/students.js',
    'src/app/admin-portal/student-details.js',
    'src/app/admin-portal/import-students.js',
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
    'src/services/authService.js',
    'src/services/createAuthService.js',
    'src/services/notificationService.js',
    'src/hooks/useForegroundRefresh.js',
  ];

  for (const relPath of screenPaths) {
    const content = await fs.readFile(path.join(MOBILE_ROOT, relPath), 'utf8');
    assert.ok(content.length > 50, `Expected non-empty module at ${relPath}`);
    assert.doesNotMatch(
      content,
      /AdminSectionPlaceholder/,
      `Unexpected placeholder reference in ${relPath}`
    );
    assert.doesNotMatch(
      content,
      /(EXPO_PUBLIC_API_URL|127\.0\.0\.1:4000|localhost:4000)/,
      `Unexpected backend server reference in ${relPath}`
    );
  }

  // Ensure generic admin@averra.edu / Admin@123 and plain-text Anuj@123 are not in bootstrap source,
  // and first-time admin-setup screen has been removed.
  await assert.rejects(() => fs.access(path.join(MOBILE_ROOT, 'src/app/admin-setup.js')));

  const bootstrapSource = await fs.readFile(
    path.join(MOBILE_ROOT, 'src/services/local/localBootstrap.js'),
    'utf8'
  );
  assert.doesNotMatch(bootstrapSource, /admin@averra\.edu/);
  assert.doesNotMatch(bootstrapSource, /Admin@123/);
  assert.doesNotMatch(bootstrapSource, /Anuj@123/);

  const [institutionLoginSource, studentLoginSource, demoCardSource, authContextSource] =
    await Promise.all([
      fs.readFile(path.join(MOBILE_ROOT, 'src/app/institution-login.js'), 'utf8'),
      fs.readFile(path.join(MOBILE_ROOT, 'src/app/student-login.js'), 'utf8'),
      fs.readFile(path.join(MOBILE_ROOT, 'src/components/DemoCredentialsCard.js'), 'utf8'),
      fs.readFile(path.join(MOBILE_ROOT, 'src/context/AuthContext.js'), 'utf8'),
    ]);

  assert.doesNotMatch(authContextSource, /needsAdminSetup|initializeAdminAccount|getAdminSetupStatus|setupInitialAdmin/);

  assert.match(demoCardSource, /Clipboard\.setStringAsync\(/);
  assert.match(demoCardSource, /Demo Credentials/);
  assert.match(demoCardSource, /Testing Only/);

  assert.match(institutionLoginSource, /<DemoCredentialsCard/);
  assert.match(institutionLoginSource, /demo\.teacher@averra\.edu/);
  assert.match(institutionLoginSource, /Teacher@123/);
  assert.doesNotMatch(institutionLoginSource, /ADM-001/);
  assert.doesNotMatch(institutionLoginSource, /anuj@averra\.edu/);
  assert.doesNotMatch(institutionLoginSource, /Anuj@123/);

  assert.match(studentLoginSource, /<DemoCredentialsCard/);
  assert.match(studentLoginSource, /stu26a0001/);
  assert.match(studentLoginSource, /stu26a0001@averra\.edu/);
  assert.match(studentLoginSource, /Student@123/);
});

test('Original Admin (Anuj Raghuwanshi / ADM-001) logs in directly with hashed initial password, supports logout/changePassword, and updates existing local Admin without duplication', async () => {
  const backingMap = new Map();
  const makeFreshClient = () =>
    createAuthService({
      storage: createMemoryAsyncStorage(backingMap),
    });

  const firstLaunch = makeFreshClient();

  // 1. Generic default Admin (admin@averra.edu / Admin@123) must NOT log in
  await assert.rejects(
    () =>
      firstLaunch.loginInstitution({
        identifier: 'admin@averra.edu',
        password: 'Admin@123',
      }),
    (err) => err instanceof ApiError && err.status === 401
  );

  // 2. Original Admin logs in directly using ADM-001 and initial password
  const loginById = await firstLaunch.loginInstitution({
    identifier: 'ADM-001',
    password: 'Anuj@123',
  });
  assert.equal(loginById.user.id, '658e0df2-96ec-48a3-964c-5c538b937727');
  assert.equal(loginById.user.name, 'Anuj Raghuwanshi');
  assert.equal(loginById.user.adminId, 'ADM-001');
  assert.equal(loginById.user.email, 'anuj@averra.edu');
  assert.equal(loginById.user.status, 'active');
  assert.equal('passwordHash' in loginById.user, false);

  // Stored accounts must hold only salted hash, never plain-text password
  const rawAccounts = backingMap.get('@averra/v1/accounts');
  assert.equal(rawAccounts.includes('Anuj@123'), false);
  const parsedAccounts = JSON.parse(rawAccounts);
  assert.equal(parsedAccounts.accounts.admins.length, 1);
  assert.match(parsedAccounts.accounts.admins[0].passwordHash, /^sha256i\$1500\$/);

  // 3. Admin dashboard, Teacher creation, Demo accounts & Student data work cleanly
  const dash = await firstLaunch.fetchAdminDashboard(loginById.token);
  assert.equal(dash.admin.email, 'anuj@averra.edu');

  const createdTeacher = await firstLaunch.createAdminTeacher(loginById.token, {
    name: 'Prof. Vikram Joshi',
    teacherId: 'TCH-401',
    email: 'vikram@averra.edu',
    password: 'TeacherPass#401',
  });
  assert.equal(createdTeacher.teacher.teacherId, 'TCH-401');

  // 4. Logout revokes Admin token
  await firstLaunch.logout(loginById.token);
  await assert.rejects(
    () => firstLaunch.fetchAdminDashboard(loginById.token),
    (err) => err instanceof ApiError && err.status === 401 && err.code === 'TOKEN_REVOKED'
  );

  // 5. Reopen app, log in via email (anuj@averra.edu), and change password
  const reopened = makeFreshClient();
  const loginByEmail = await reopened.loginInstitution({
    identifier: 'anuj@averra.edu',
    password: 'Anuj@123',
  });
  assert.equal(loginByEmail.user.adminId, 'ADM-001');

  const changedPass = await reopened.changePassword({
    token: loginByEmail.token,
    currentPassword: 'Anuj@123',
    newPassword: 'UpdatedAnujPass#2026',
  });
  assert.equal(changedPass.user.email, 'anuj@averra.edu');

  // 6. After changing password, restarting app MUST preserve the updated password (not overwrite it)
  const reopenedAfterChange = makeFreshClient();
  await assert.rejects(
    () =>
      reopenedAfterChange.loginInstitution({
        identifier: 'ADM-001',
        password: 'Anuj@123',
      }),
    (err) => err instanceof ApiError && err.status === 401
  );

  const loginUpdated = await reopenedAfterChange.loginInstitution({
    identifier: 'ADM-001',
    password: 'UpdatedAnujPass#2026',
  });
  assert.equal(loginUpdated.user.name, 'Anuj Raghuwanshi');

  // Existing Teacher created earlier is preserved untouched
  const teachersDir = await reopenedAfterChange.fetchAdminTeachers(loginUpdated.token);
  assert.equal(teachersDir.teachers.length, 1);
  assert.equal(teachersDir.teachers[0].teacherId, 'TCH-401');

  // 7. Existing local Admin (including legacy Averra Administrator / admin@averra.edu from v1 seed)
  // gets identity + passwordHash updated ONCE without duplication, preserving Teachers & Students.
  const existingMap = new Map();
  existingMap.set(
    '@averra/v1/accounts',
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      counters: {
        students: {},
      },
      accounts: {
        admins: [
          {
            id: 'existing-admin-uuid',
            name: 'Averra Administrator',
            adminId: 'ADM-001',
            email: 'admin@averra.edu',
            role: 'admin',
            status: 'active',
            passwordHash: 'sha256i$1500$00112233445566778899aabbccddeeff$deadbeef',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        teachers: [
          {
            id: 'existing-teacher-uuid',
            name: 'Existing Teacher',
            teacherId: 'TCH-999',
            email: 'existing.teacher@averra.edu',
            role: 'teacher',
            status: 'active',
            passwordHash: 'sha256i$1500$00112233445566778899aabbccddeeff$keepme',
          },
        ],
        students: [
          {
            id: 'existing-student-uuid',
            name: 'Existing Student',
            studentId: 'STU9901',
            email: 'existing.student@averra.edu',
            role: 'student',
            status: 'active',
            passwordHash: 'sha256i$1500$00112233445566778899aabbccddeeff$keepme2',
          },
        ],
      },
    })
  );
  existingMap.set(
    '@averra/v1/settings',
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      institutionDomain: 'averra.edu',
      passwordMinLength: 8,
      bootstrapInitialized: true,
      demoInitialized: true,
      adminPasswordSeedVersion: 'anuj-initial-v1',
    })
  );

  const migratedClient = createAuthService({
    storage: createMemoryAsyncStorage(existingMap),
  });

  // Legacy admin@averra.edu must no longer authenticate after migration
  await assert.rejects(
    () =>
      migratedClient.loginInstitution({
        identifier: 'admin@averra.edu',
        password: 'Anuj@123',
      }),
    (err) => err instanceof ApiError && err.status === 401
  );

  const migratedLoginByEmail = await migratedClient.loginInstitution({
    identifier: 'anuj@averra.edu',
    password: 'Anuj@123',
  });
  assert.equal(migratedLoginByEmail.user.id, 'existing-admin-uuid');
  assert.equal(migratedLoginByEmail.user.name, 'Anuj Raghuwanshi');
  assert.equal(migratedLoginByEmail.user.adminId, 'ADM-001');
  assert.equal(migratedLoginByEmail.user.email, 'anuj@averra.edu');

  const migratedLoginById = await migratedClient.loginInstitution({
    identifier: 'ADM-001',
    password: 'Anuj@123',
  });
  assert.equal(migratedLoginById.user.id, 'existing-admin-uuid');
  assert.equal(migratedLoginById.user.email, 'anuj@averra.edu');

  const migratedAccounts = JSON.parse(existingMap.get('@averra/v1/accounts'));
  assert.equal(migratedAccounts.accounts.admins.length, 1);
  assert.equal(migratedAccounts.accounts.admins[0].id, 'existing-admin-uuid');
  assert.equal(migratedAccounts.accounts.admins[0].name, 'Anuj Raghuwanshi');
  assert.equal(migratedAccounts.accounts.admins[0].adminId, 'ADM-001');
  assert.equal(migratedAccounts.accounts.admins[0].email, 'anuj@averra.edu');
  assert.equal(migratedAccounts.accounts.admins[0].createdAt, '2026-01-01T00:00:00.000Z');

  const preservedTeacher = migratedAccounts.accounts.teachers.find(
    (item) => item.teacherId === 'TCH-999'
  );
  assert.ok(preservedTeacher);
  assert.equal(
    preservedTeacher.passwordHash,
    'sha256i$1500$00112233445566778899aabbccddeeff$keepme'
  );

  const preservedStudent = migratedAccounts.accounts.students.find(
    (item) => item.studentId === 'STU9901'
  );
  assert.ok(preservedStudent);
  assert.equal(
    preservedStudent.passwordHash,
    'sha256i$1500$00112233445566778899aabbccddeeff$keepme2'
  );
});
