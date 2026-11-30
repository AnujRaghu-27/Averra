import { generateUuid } from './localCrypto.js';

export class ApiError extends Error {
  constructor(
    message,
    { status = 0, code = 'UNKNOWN_ERROR', isNetworkError = false, isTimeout = false } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
    this.isTimeout = isTimeout;
  }
}

export const ROLES = Object.freeze({
  ADMIN: 'admin',
  TEACHER: 'teacher',
  STUDENT: 'student',
});

export const ACCOUNT_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
});

export function normalizeEmail(email) {
  if (typeof email !== 'string') {
    return '';
  }
  return email.trim().toLowerCase();
}

export function createAdminRecord({
  id = generateUuid(),
  name,
  adminId,
  email,
  passwordHash,
  status = ACCOUNT_STATUS.ACTIVE,
}) {
  const now = new Date().toISOString();
  return {
    id,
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

export function createTeacherRecord({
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
    id: generateUuid(),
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

export function createStudentRecord({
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
    id: generateUuid(),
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

export function sanitizeAccount(account) {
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
