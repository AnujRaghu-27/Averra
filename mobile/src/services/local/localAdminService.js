import { hashLocalPassword } from './localCrypto.js';
import {
  ACCOUNT_STATUS,
  ApiError,
  ROLES,
  createTeacherRecord,
  sanitizeAccount,
} from './localModels.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDENT_YEAR_PATTERN = /^\d{2}$/;
const STUDENT_SERIES_PATTERN = /^[a-z]$/i;

function sortAccountsNewestFirst(accounts) {
  return [...accounts].sort((a, b) => {
    const timeA = Date.parse(a.createdAt || '') || 0;
    const timeB = Date.parse(b.createdAt || '') || 0;
    return timeB - timeA;
  });
}

export function createLocalAdminService({ store }) {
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

    const recentAccounts = sortAccountsNewestFirst(managedAccounts)
      .slice(0, 8)
      .map(sanitizeAccount);

    return {
      admin: sanitizeAccount(adminUser),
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

  async function findManagedAccount(accountId, expectedRole = null) {
    const existing = await store.findById(accountId);
    if (!existing || (expectedRole && existing.role !== expectedRole)) {
      const roleLabel =
        expectedRole === ROLES.TEACHER
          ? 'Teacher'
          : expectedRole === ROLES.STUDENT
            ? 'Student'
            : null;
      throw new ApiError(
        roleLabel ? `${roleLabel} account not found.` : 'Account not found.',
        { status: 404, code: 'ACCOUNT_NOT_FOUND' }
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
    const normalizedStatus =
      typeof status === 'string' ? status.trim().toLowerCase() : 'all';
    if (!['all', ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.INACTIVE].includes(normalizedStatus)) {
      throw new ApiError('Status filter must be all, active, or inactive.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    const allRoleRecords = await store.getAccountsByRole(role);
    const records = allRoleRecords.filter((item) => !item.isDemo);
    const activeCount = records.filter(
      (item) => item.status === ACCOUNT_STATUS.ACTIVE
    ).length;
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
    const nextPreview = await store.previewNextStudentCredentials();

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
    if (typeof name !== 'string' || !name.trim()) {
      throw new ApiError('Account holder name is required.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    if (
      typeof teacherId !== 'string' ||
      !teacherId.trim() ||
      typeof email !== 'string' ||
      !EMAIL_PATTERN.test(email.trim()) ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      throw new ApiError(
        'Name, Teacher ID, valid institutional email, and a password of at least 8 characters are required.',
        { status: 400, code: 'VALIDATION_ERROR' }
      );
    }

    const passwordHash = await hashLocalPassword(password);
    const record = createTeacherRecord({
      name,
      teacherId,
      email,
      passwordHash,
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: true,
    });

    try {
      const created = await store.createAccount(ROLES.TEACHER, record);
      const sanitized = sanitizeAccount(created);
      return { teacher: sanitized, account: sanitized };
    } catch (error) {
      if (error.code === 'DUPLICATE_EMAIL' || error.code === 'DUPLICATE_ROLE_ID') {
        throw new ApiError(error.message, { status: 409, code: error.code });
      }
      throw error;
    }
  }

  async function createStudent({ name, year, series }) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new ApiError('Account holder name is required.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    const resolvedYear =
      year !== undefined && year !== null && String(year).trim() !== ''
        ? String(year).trim()
        : String(new Date().getFullYear()).slice(-2);
    const resolvedSeries =
      series !== undefined && series !== null && String(series).trim() !== ''
        ? String(series).trim().toLowerCase()
        : 'a';

    if (!STUDENT_YEAR_PATTERN.test(resolvedYear)) {
      throw new ApiError('Student registration year must be 2 digits.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    if (!STUDENT_SERIES_PATTERN.test(resolvedSeries)) {
      throw new ApiError('Student series identifier must be a single letter (a-z).', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    try {
      const { account, initialPassword } = await store.createStudentWithGeneratedId({
        name,
        year: resolvedYear,
        series: resolvedSeries,
        status: ACCOUNT_STATUS.ACTIVE,
        hashPasswordFn: hashLocalPassword,
      });
      const sanitized = sanitizeAccount(account);
      return {
        student: sanitized,
        account: sanitized,
        initialPassword,
      };
    } catch (error) {
      if (error.code === 'DUPLICATE_EMAIL' || error.code === 'DUPLICATE_ROLE_ID') {
        throw new ApiError(error.message, { status: 409, code: error.code });
      }
      if (error.code === 'VALIDATION_ERROR' || error.code === 'SEQUENCE_EXHAUSTED') {
        throw new ApiError(error.message, { status: 400, code: error.code });
      }
      throw error;
    }
  }

  async function updateAccountStatus({ accountId, status, expectedRole = null }) {
    if (![ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.INACTIVE].includes(status)) {
      throw new ApiError('Account status must be active or inactive.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    const existing = await findManagedAccount(accountId, expectedRole);
    if (existing.role === ROLES.ADMIN) {
      throw new ApiError(
        'Admin account status cannot be modified.',
        { status: 403, code: 'FORBIDDEN' }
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
      throw new ApiError('New temporary password must be at least 8 characters.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    const existing = await findManagedAccount(accountId, expectedRole);
    if (existing.role === ROLES.ADMIN) {
      throw new ApiError(
        'Admin password cannot be reset through this endpoint.',
        { status: 403, code: 'FORBIDDEN' }
      );
    }

    const nextHash = await hashLocalPassword(newPassword);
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
      throw new ApiError('Unable to derive initial password from Student ID.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    const nextHash = await hashLocalPassword(generatedInitialPassword);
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
      admin: sanitizeAccount(adminUser),
      policy: {
        institutionDomain: 'averra.edu',
        studentIdPrefix: `stu${year}a`,
        nextStudentIdPreview: preview.studentId,
        passwordMinLength: 8,
        sessionStorageMode: 'async-storage',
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
      throw new ApiError('Administrator account not found.', {
        status: 404,
        code: 'ACCOUNT_NOT_FOUND',
      });
    }

    const trimmedName = typeof name === 'string' ? name.trim() : existing.name;
    const targetEmail =
      typeof email === 'string' && email.trim()
        ? email.trim().toLowerCase()
        : existing.email;

    if (!trimmedName || trimmedName.length < 2) {
      throw new ApiError('Administrator full name must be at least 2 characters.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    if (!EMAIL_PATTERN.test(targetEmail)) {
      throw new ApiError('Please enter a valid institutional email.', {
        status: 400,
        code: 'VALIDATION_ERROR',
      });
    }

    try {
      const updated = await store.updateAdminProfile(adminId, {
        name: trimmedName,
        email: targetEmail,
      });
      return { admin: sanitizeAccount(updated) };
    } catch (error) {
      if (error.code === 'DUPLICATE_EMAIL') {
        throw new ApiError(error.message, { status: 409, code: 'DUPLICATE_EMAIL' });
      }
      throw error;
    }
  }

  return {
    getDashboardSummary,
    getAdminSettings,
    updateAdminProfile,
    listTeachers,
    listStudents,
    getTeacherById,
    getStudentById,
    createTeacher,
    createStudent,
    updateAccountStatus,
    resetAccountPassword,
    resetStudentPassword,
  };
}
