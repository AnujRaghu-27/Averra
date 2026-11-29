const crypto = require('crypto');

const ROLES = Object.freeze({
  ADMIN: 'admin',
  TEACHER: 'teacher',
  STUDENT: 'student',
});

const ACCOUNT_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
});

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    return '';
  }
  return email.trim().toLowerCase();
}

function createAdminRecord({ name, adminId, email, passwordHash, status = ACCOUNT_STATUS.ACTIVE }) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    role: ROLES.ADMIN,
    name: name.trim(),
    adminId: adminId.trim(),
    email: normalizeEmail(email),
    passwordHash,
    status,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
}

function createTeacherRecord({
  name,
  teacherId,
  email,
  passwordHash,
  status = ACCOUNT_STATUS.ACTIVE,
  mustChangePassword = true,
  isDemo = false,
}) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    role: ROLES.TEACHER,
    name: name.trim(),
    teacherId: teacherId.trim(),
    email: normalizeEmail(email),
    passwordHash,
    status,
    mustChangePassword: Boolean(mustChangePassword),
    ...(isDemo ? { isDemo: true } : {}),
    passwordChangedAt: null,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
}

function createStudentRecord({
  name,
  studentId,
  email,
  passwordHash,
  status = ACCOUNT_STATUS.ACTIVE,
  mustChangePassword = true,
  isDemo = false,
}) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    role: ROLES.STUDENT,
    name: name.trim(),
    studentId: studentId.trim(),
    email: normalizeEmail(email),
    passwordHash,
    status,
    mustChangePassword: Boolean(mustChangePassword),
    ...(isDemo ? { isDemo: true } : {}),
    passwordChangedAt: null,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
}

/**
 * Strips sensitive fields (such as passwordHash) before returning account data.
 */
function sanitizeAccount(account) {
  if (!account) {
    return null;
  }

  const base = {
    id: account.id,
    role: account.role,
    name: account.name,
    email: account.email,
    status: account.status,
    ...(account.isDemo ? { isDemo: true } : {}),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastLoginAt: account.lastLoginAt || null,
  };

  if (account.role === ROLES.ADMIN) {
    base.adminId = account.adminId;
  } else if (account.role === ROLES.TEACHER) {
    base.teacherId = account.teacherId;
    base.mustChangePassword = Boolean(account.mustChangePassword);
    base.passwordChangedAt = account.passwordChangedAt || null;
  } else if (account.role === ROLES.STUDENT) {
    base.studentId = account.studentId;
    base.mustChangePassword = Boolean(account.mustChangePassword);
    base.passwordChangedAt = account.passwordChangedAt || null;
  }

  return base;
}

module.exports = {
  ROLES,
  ACCOUNT_STATUS,
  normalizeEmail,
  createAdminRecord,
  createTeacherRecord,
  createStudentRecord,
  sanitizeAccount,
};
