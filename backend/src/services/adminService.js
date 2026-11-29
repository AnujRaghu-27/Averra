const { AppError } = require('../middleware/errorHandler');
const {
  ACCOUNT_STATUS,
  ROLES,
  createTeacherRecord,
  sanitizeAccount,
} = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const { hashPassword } = require('./passwordService');

const STUDENT_YEAR_PATTERN = /^\d{2}$/;
const STUDENT_SERIES_PATTERN = /^[a-z]$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sortAccountsNewestFirst(accounts) {
  return [...accounts].sort((a, b) => {
    const aTime = Date.parse(a.createdAt || '') || 0;
    const bTime = Date.parse(b.createdAt || '') || 0;
    return bTime - aTime;
  });
}

function createAdminService({ store = accountStore } = {}) {
  async function getDashboardSummary(adminUser) {
    const accounts = await store.getAllAccounts();
    const managedAccounts = [...accounts.teachers, ...accounts.students];
    const activeAccounts = managedAccounts.filter(
      (account) => account.status === ACCOUNT_STATUS.ACTIVE
    ).length;
    const inactiveAccounts = managedAccounts.filter(
      (account) => account.status === ACCOUNT_STATUS.INACTIVE
    ).length;

    const recentAccounts = managedAccounts
      .map((account) => {
        const sanitized = sanitizeAccount(account);
        return {
          ...sanitized,
          institutionalId: sanitized.teacherId || sanitized.studentId || null,
        };
      })
      .sort((a, b) => {
        const aTime = Date.parse(a.createdAt || '') || 0;
        const bTime = Date.parse(b.createdAt || '') || 0;
        return bTime - aTime;
      })
      .slice(0, 5);

    return {
      admin: adminUser,
      summary: {
        admins: accounts.admins.length,
        teachers: accounts.teachers.length,
        students: accounts.students.length,
        active: activeAccounts,
        inactive: inactiveAccounts,
      },
      overview: {
        totalTeachers: accounts.teachers.length,
        totalStudents: accounts.students.length,
        activeAccounts,
        inactiveAccounts,
        recentAccounts,
      },
    };
  }

  async function listAccounts({ role = null } = {}) {
    if (role && ![ROLES.TEACHER, ROLES.STUDENT].includes(role)) {
      throw new AppError(
        'Role filter must be either teacher or student.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const accounts = await store.getAllAccounts();
    const teachers = accounts.teachers.map(sanitizeAccount);
    const students = accounts.students.map(sanitizeAccount);

    if (role === ROLES.TEACHER) {
      return { accounts: teachers };
    }
    if (role === ROLES.STUDENT) {
      return { accounts: students };
    }

    return {
      accounts: [...teachers, ...students],
    };
  }

  async function createManagedAccount({
    role,
    name,
    roleId,
    email,
    password,
    year,
    series,
  }) {
    if (![ROLES.TEACHER, ROLES.STUDENT].includes(role)) {
      throw new AppError(
        'Admin can only create teacher or student accounts.',
        400,
        'VALIDATION_ERROR'
      );
    }

    if (typeof name !== 'string' || !name.trim()) {
      throw new AppError('Account holder name is required.', 400, 'VALIDATION_ERROR');
    }

    if (role === ROLES.STUDENT) {
      const resolvedYear =
        year !== undefined && year !== null && String(year).trim() !== ''
          ? String(year).trim()
          : String(new Date().getFullYear()).slice(-2);
      const resolvedSeries =
        series !== undefined && series !== null && String(series).trim() !== ''
          ? String(series).trim().toLowerCase()
          : 'a';

      if (!STUDENT_YEAR_PATTERN.test(resolvedYear)) {
        throw new AppError('Student registration year must be 2 digits.', 400, 'VALIDATION_ERROR');
      }

      if (!STUDENT_SERIES_PATTERN.test(resolvedSeries)) {
        throw new AppError('Student series identifier must be a single letter (a-z).', 400, 'VALIDATION_ERROR');
      }

      const { account, initialPassword } = await store.createStudentWithGeneratedId({
        name,
        year: resolvedYear,
        series: resolvedSeries,
        status: ACCOUNT_STATUS.ACTIVE,
        hashPasswordFn: hashPassword,
      });

      return {
        account: sanitizeAccount(account),
        initialPassword,
      };
    }

    if (
      typeof roleId !== 'string' ||
      !roleId.trim() ||
      typeof email !== 'string' ||
      !EMAIL_PATTERN.test(email.trim()) ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      throw new AppError(
        'Name, Teacher ID, valid institutional email, and a password of at least 8 characters are required.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const passwordHash = await hashPassword(password);
    const record = createTeacherRecord({
      name,
      teacherId: roleId,
      email,
      passwordHash,
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: true,
    });

    try {
      const created = await store.createAccount(role, record);
      return { account: sanitizeAccount(created) };
    } catch (error) {
      if (error.code === 'DUPLICATE_EMAIL' || error.code === 'DUPLICATE_ROLE_ID') {
        throw new AppError(error.message, 409, error.code);
      }
      throw error;
    }
  }

  async function findManagedAccount(accountId, expectedRole = null) {
    const existing = await store.findById(accountId);
    if (!existing || (expectedRole && existing.role !== expectedRole)) {
      throw new AppError(
        expectedRole === ROLES.TEACHER ? 'Teacher account not found.' : 'Account not found.',
        404,
        'ACCOUNT_NOT_FOUND'
      );
    }
    return existing;
  }

  async function listTeachers({ search = '', status = 'all' } = {}) {
    const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : 'all';
    if (!['all', ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.INACTIVE].includes(normalizedStatus)) {
      throw new AppError(
        'Status filter must be all, active, or inactive.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const teachers = await store.getAccountsByRole(ROLES.TEACHER);
    const activeCount = teachers.filter((item) => item.status === ACCOUNT_STATUS.ACTIVE).length;
    const inactiveCount = teachers.filter(
      (item) => item.status === ACCOUNT_STATUS.INACTIVE
    ).length;

    const query = typeof search === 'string' ? search.trim().toLowerCase() : '';
    const filtered = sortAccountsNewestFirst(teachers).filter((teacher) => {
      if (normalizedStatus !== 'all' && teacher.status !== normalizedStatus) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [teacher.name, teacher.teacherId, teacher.email]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });

    return {
      teachers: filtered.map(sanitizeAccount),
      summary: {
        total: teachers.length,
        active: activeCount,
        inactive: inactiveCount,
      },
    };
  }

  async function getTeacherById(accountId) {
    const teacher = await findManagedAccount(accountId, ROLES.TEACHER);
    return { teacher: sanitizeAccount(teacher) };
  }

  async function createTeacher({ name, teacherId, email, password }) {
    const created = await createManagedAccount({
      role: ROLES.TEACHER,
      name,
      roleId: teacherId,
      email,
      password,
    });
    return {
      teacher: created.account,
      account: created.account,
    };
  }

  async function updateAccountStatus({ accountId, status, expectedRole = null }) {
    if (![ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.INACTIVE].includes(status)) {
      throw new AppError(
        'Account status must be active or inactive.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const existing = await findManagedAccount(accountId, expectedRole);

    if (existing.role === ROLES.ADMIN) {
      throw new AppError(
        'Admin account status cannot be modified through this endpoint.',
        403,
        'FORBIDDEN'
      );
    }

    const updated = await store.updateAccount(accountId, (account) => ({
      ...account,
      status,
    }));

    const sanitized = sanitizeAccount(updated);
    return expectedRole === ROLES.TEACHER
      ? { teacher: sanitized, account: sanitized }
      : { account: sanitized };
  }

  async function resetAccountPassword({ accountId, newPassword, expectedRole = null }) {
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      throw new AppError(
        'New temporary password must be at least 8 characters.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const existing = await findManagedAccount(accountId, expectedRole);

    if (existing.role === ROLES.ADMIN) {
      throw new AppError(
        'Admin password cannot be reset through this endpoint.',
        403,
        'FORBIDDEN'
      );
    }

    const nextHash = await hashPassword(newPassword);
    const updated = await store.updateAccount(accountId, (account) => ({
      ...account,
      passwordHash: nextHash,
      mustChangePassword: true,
    }));

    const sanitized = sanitizeAccount(updated);
    return expectedRole === ROLES.TEACHER
      ? { teacher: sanitized, account: sanitized }
      : { account: sanitized };
  }

  return {
    getDashboardSummary,
    listAccounts,
    listTeachers,
    getTeacherById,
    createTeacher,
    createManagedAccount,
    updateAccountStatus,
    resetAccountPassword,
  };
}

const adminService = createAdminService();

module.exports = {
  createAdminService,
  adminService,
};
