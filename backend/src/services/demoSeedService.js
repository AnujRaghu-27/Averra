const { env } = require('../config/env');
const {
  ACCOUNT_STATUS,
  ROLES,
  createStudentRecord,
  createTeacherRecord,
  normalizeEmail,
  sanitizeAccount,
} = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const { attendanceStore } = require('../storage/attendanceStore');
const { hashPassword } = require('./passwordService');

const PLACEHOLDER_PASSWORDS = new Set([
  'change-this-demo-teacher-password',
  'change-this-demo-student-password',
  'change-this-password',
  'password',
  '12345678',
]);

function isValidSeedPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    !PLACEHOLDER_PASSWORDS.has(password)
  );
}

async function resolveOrCreateDemoTeacher({ store, teacherConfig, conflicts }) {
  const email = normalizeEmail(teacherConfig?.email);
  const teacherId = String(teacherConfig?.teacherId || '').trim();
  const name = String(teacherConfig?.name || 'Demo Teacher').trim();
  const password = teacherConfig?.password || '';

  if (!email || !teacherId || !isValidSeedPassword(password)) {
    conflicts.push({
      role: ROLES.TEACHER,
      identifier: email || teacherId || 'teacher',
      reason: 'INVALID_OR_UNCONFIGURED_DEMO_CREDENTIALS',
      message:
        'Demo Teacher credentials are missing or use a placeholder password in backend/.env.',
    });
    return null;
  }

  const byEmail = await store.findByEmail(email);
  const byId = await store.findByIdentifier(teacherId, ROLES.TEACHER);

  if (byEmail?.isDemo) {
    return { account: sanitizeAccount(byEmail), created: false };
  }
  if (byId?.isDemo) {
    return { account: sanitizeAccount(byId), created: false };
  }

  if (byEmail || byId) {
    const conflicting = byEmail || byId;
    conflicts.push({
      role: ROLES.TEACHER,
      identifier: conflicting.email || conflicting.teacherId,
      reason: 'INSTITUTIONAL_ACCOUNT_CONFLICT',
      message: `Skipped Demo Teacher (${email}): existing institutional account already uses this ID or email.`,
    });
    return null;
  }

  const passwordHash = await hashPassword(password);
  const record = createTeacherRecord({
    name,
    teacherId,
    email,
    passwordHash,
    status: ACCOUNT_STATUS.ACTIVE,
    mustChangePassword: false,
    isDemo: true,
  });

  const saved = await store.createAccount(ROLES.TEACHER, record);
  return { account: sanitizeAccount(saved), created: true };
}

async function resolveOrCreateDemoStudent({ store, studentConfig, conflicts }) {
  const email = normalizeEmail(studentConfig?.email);
  const studentId = String(studentConfig?.studentId || '').trim();
  const name = String(studentConfig?.name || 'Demo Student').trim();
  const password = studentConfig?.password || '';

  if (!email || !studentId || !isValidSeedPassword(password)) {
    conflicts.push({
      role: ROLES.STUDENT,
      identifier: studentId || email || 'student',
      reason: 'INVALID_OR_UNCONFIGURED_DEMO_CREDENTIALS',
      message:
        'Demo Student credentials are missing or use a placeholder password in backend/.env.',
    });
    return null;
  }

  const byEmail = await store.findByEmail(email);
  const byId = await store.findByIdentifier(studentId, ROLES.STUDENT);

  if (byEmail?.isDemo) {
    return { account: sanitizeAccount(byEmail), created: false };
  }
  if (byId?.isDemo) {
    return { account: sanitizeAccount(byId), created: false };
  }

  if (byEmail || byId) {
    const conflicting = byEmail || byId;
    conflicts.push({
      role: ROLES.STUDENT,
      identifier: conflicting.studentId || conflicting.email,
      reason: 'INSTITUTIONAL_ACCOUNT_CONFLICT',
      message: `Skipped Demo Student (${studentId} / ${email}): existing institutional account already uses this Student ID or email.`,
    });
    return null;
  }

  const passwordHash = await hashPassword(password);
  const record = createStudentRecord({
    name,
    studentId,
    email,
    passwordHash,
    status: ACCOUNT_STATUS.ACTIVE,
    mustChangePassword: false,
    isDemo: true,
  });

  const saved = await store.createAccount(ROLES.STUDENT, record);
  return { account: sanitizeAccount(saved), created: true };
}

/**
 * Controlled demo seeding and safe reset service.
 * Never touches Admin accounts and never overwrites non-demo institutional records.
 */
async function ensureDemoEnvironment({
  store = accountStore,
  attendance = attendanceStore,
  demoConfig = env.demo,
  reset = false,
} = {}) {
  await store.init();
  await attendance.init();

  if (!demoConfig?.enabled && !reset) {
    return {
      enabled: false,
      teacher: null,
      student: null,
      fixtures: { createdClasses: 0, createdSessions: 0, createdRecords: 0 },
      conflicts: [],
    };
  }

  if (reset) {
    await attendance.clearDemoData();
    await store.removeDemoAccounts();
  }

  const conflicts = [];
  const teacherResult = await resolveOrCreateDemoTeacher({
    store,
    teacherConfig: demoConfig?.teacher,
    conflicts,
  });
  const studentResult = await resolveOrCreateDemoStudent({
    store,
    studentConfig: demoConfig?.student,
    conflicts,
  });

  const fixtures = teacherResult?.account
    ? await attendance.seedDemoFixtures({
        demoTeacherAccountId: teacherResult.account.id,
        demoStudentAccountId: studentResult?.account?.id || null,
        reset,
      })
    : { createdClasses: 0, createdSessions: 0, createdRecords: 0, skipped: true };

  return {
    enabled: true,
    reset: Boolean(reset),
    teacher: teacherResult,
    student: studentResult,
    fixtures,
    conflicts,
  };
}

module.exports = {
  isValidSeedPassword,
  ensureDemoEnvironment,
};
