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
    const institutionalTeachers = accounts.teachers.filter((a) => !a.isDemo);
    const institutionalStudents = accounts.students.filter((a) => !a.isDemo);
    const managedAccounts = [...institutionalTeachers, ...institutionalStudents];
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
        teachers: institutionalTeachers.length,
        students: institutionalStudents.length,
        active: activeAccounts,
        inactive: inactiveAccounts,
      },
      overview: {
        totalTeachers: institutionalTeachers.length,
        totalStudents: institutionalStudents.length,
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
    const teachers = accounts.teachers.filter((a) => !a.isDemo).map(sanitizeAccount);
    const students = accounts.students.filter((a) => !a.isDemo).map(sanitizeAccount);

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

      try {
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
      } catch (error) {
        if (error.code === 'DUPLICATE_EMAIL' || error.code === 'DUPLICATE_ROLE_ID') {
          throw new AppError(error.message, 409, error.code);
        }
        if (error.code === 'VALIDATION_ERROR' || error.code === 'SEQUENCE_EXHAUSTED') {
          throw new AppError(error.message, 400, error.code);
        }
        throw error;
      }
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
      const roleLabel =
        expectedRole === ROLES.TEACHER
          ? 'Teacher'
          : expectedRole === ROLES.STUDENT
            ? 'Student'
            : null;
      throw new AppError(
        roleLabel ? `${roleLabel} account not found.` : 'Account not found.',
        404,
        'ACCOUNT_NOT_FOUND'
      );
    }
    return existing;
  }

  async function queryRoleDirectory({
    role,
    idField,
    search = '',
    status = 'all',
    page = null,
    limit = null,
  }) {
    const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : 'all';
    if (!['all', ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.INACTIVE].includes(normalizedStatus)) {
      throw new AppError(
        'Status filter must be all, active, or inactive.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const allRoleRecords = await store.getAccountsByRole(role);
    const records = allRoleRecords.filter((item) => !item.isDemo);
    const activeCount = records.filter((item) => item.status === ACCOUNT_STATUS.ACTIVE).length;
    const inactiveCount = records.filter(
      (item) => item.status === ACCOUNT_STATUS.INACTIVE
    ).length;

    const query = typeof search === 'string' ? search.trim().toLowerCase() : '';
    const filtered = sortAccountsNewestFirst(records).filter((item) => {
      if (normalizedStatus !== 'all' && item.status !== normalizedStatus) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [item.name, item[idField], item.email]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });

    const summary = {
      total: records.length,
      active: activeCount,
      inactive: inactiveCount,
    };

    if (page === null && limit === null) {
      return {
        items: filtered.map(sanitizeAccount),
        summary,
        pagination: null,
      };
    }

    const parsedLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 100);
    const parsedPage = Math.max(Number.parseInt(page, 10) || 1, 1);
    const totalMatches = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalMatches / parsedLimit));
    const safePage = Math.min(parsedPage, totalPages);
    const offset = (safePage - 1) * parsedLimit;
    const sliced = filtered.slice(offset, offset + parsedLimit).map(sanitizeAccount);

    return {
      items: sliced,
      summary,
      pagination: {
        page: safePage,
        limit: parsedLimit,
        total: totalMatches,
        totalPages,
        hasMore: safePage < totalPages,
      },
    };
  }

  async function listTeachers({ search = '', status = 'all' } = {}) {
    const result = await queryRoleDirectory({
      role: ROLES.TEACHER,
      idField: 'teacherId',
      search,
      status,
    });
    return {
      teachers: result.items,
      summary: result.summary,
    };
  }

  async function listStudents({ search = '', status = 'all', page = 1, limit = 25 } = {}) {
    const result = await queryRoleDirectory({
      role: ROLES.STUDENT,
      idField: 'studentId',
      search,
      status,
      page,
      limit,
    });
    const nextPreview =
      typeof store.previewNextStudentCredentials === 'function'
        ? await store.previewNextStudentCredentials()
        : null;

    return {
      students: result.items,
      summary: result.summary,
      pagination: result.pagination,
      nextPreview,
    };
  }

  async function getTeacherById(accountId) {
    const teacher = await findManagedAccount(accountId, ROLES.TEACHER);
    return { teacher: sanitizeAccount(teacher) };
  }

  async function getStudentById(accountId) {
    const student = await findManagedAccount(accountId, ROLES.STUDENT);
    return { student: sanitizeAccount(student) };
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

  async function createStudent({ name, year, series }) {
    const created = await createManagedAccount({
      role: ROLES.STUDENT,
      name,
      year,
      series,
    });
    return {
      student: created.account,
      account: created.account,
      initialPassword: created.initialPassword,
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
    if (expectedRole === ROLES.TEACHER) {
      return { teacher: sanitized, account: sanitized };
    }
    if (expectedRole === ROLES.STUDENT) {
      return { student: sanitized, account: sanitized };
    }
    return { account: sanitized };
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

  async function resetStudentPassword(accountId) {
    const existing = await findManagedAccount(accountId, ROLES.STUDENT);
    const generatedInitialPassword = String(existing.studentId || '').trim().split('@')[0];

    if (!generatedInitialPassword || generatedInitialPassword.length < 4) {
      throw new AppError(
        'Unable to derive initial password from Student ID.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const nextHash = await hashPassword(generatedInitialPassword);
    const updated = await store.updateAccount(accountId, (account) => ({
      ...account,
      passwordHash: nextHash,
      mustChangePassword: true,
    }));

    const sanitized = sanitizeAccount(updated);
    return {
      student: sanitized,
      account: sanitized,
      initialPassword: generatedInitialPassword,
    };
  }

  async function getAdminSettings(adminUser) {
    const accounts = await store.getAllAccounts();
    const year = String(new Date().getFullYear()).slice(-2);
    const preview = await store.previewNextStudentCredentials({ year, series: 'a' });
    return {
      admin: adminUser,
      policy: {
        institutionDomain: 'averra.edu',
        studentIdPrefix: `stu${year}a`,
        nextStudentIdPreview: preview.studentId,
        passwordMinLength: 8,
        sessionStorageMode: 'json-file',
      },
      counts: {
        admins: accounts.admins.length,
        teachers: accounts.teachers.filter((a) => !a.isDemo).length,
        students: accounts.students.filter((a) => !a.isDemo).length,
      },
    };
  }

  async function updateAdminProfile({ adminId, name, email }) {
    const existing = await store.findById(adminId);
    if (!existing || existing.role !== ROLES.ADMIN) {
      throw new AppError('Administrator account not found.', 404, 'ACCOUNT_NOT_FOUND');
    }

    const trimmedName = typeof name === 'string' ? name.trim() : existing.name;
    const targetEmail =
      typeof email === 'string' && email.trim()
        ? email.trim().toLowerCase()
        : existing.email;

    if (!trimmedName || trimmedName.length < 2) {
      throw new AppError(
        'Administrator full name must be at least 2 characters.',
        400,
        'VALIDATION_ERROR'
      );
    }

    if (!EMAIL_PATTERN.test(targetEmail)) {
      throw new AppError('Please enter a valid institutional email.', 400, 'VALIDATION_ERROR');
    }

    try {
      const updated = await store.updateAdminProfile(adminId, {
        name: trimmedName,
        email: targetEmail,
      });
      return { admin: sanitizeAccount(updated) };
    } catch (error) {
      if (error.code === 'DUPLICATE_EMAIL') {
        throw new AppError(error.message, 409, 'DUPLICATE_EMAIL');
      }
      throw error;
    }
  }

  return {
    getDashboardSummary,
    getAdminSettings,
    updateAdminProfile,
    listAccounts,
    listTeachers,
    listStudents,
    getTeacherById,
    getStudentById,
    createTeacher,
    createStudent,
    createManagedAccount,
    updateAccountStatus,
    resetAccountPassword,
    resetStudentPassword,
  };
}

const adminService = createAdminService();

module.exports = {
  createAdminService,
  adminService,
};
