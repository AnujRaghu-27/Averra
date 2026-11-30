import {
  AVERRA_STORAGE_KEYS,
  createAsyncStorageManager,
} from './asyncStorageClient.js';
import {
  ACCOUNT_STATUS,
  ROLES,
  createStudentRecord,
  normalizeEmail,
} from './localModels.js';

const ROLE_COLLECTION_KEY = Object.freeze({
  [ROLES.ADMIN]: 'admins',
  [ROLES.TEACHER]: 'teachers',
  [ROLES.STUDENT]: 'students',
});

const ROLE_UNIQUE_ID_FIELD = Object.freeze({
  [ROLES.ADMIN]: 'adminId',
  [ROLES.TEACHER]: 'teacherId',
  [ROLES.STUDENT]: 'studentId',
});

function createEmptyAccountPayload() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    counters: {
      students: {},
    },
    accounts: {
      admins: [],
      teachers: [],
      students: [],
    },
  };
}

function validateAccountPayload(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !payload.accounts ||
    !Array.isArray(payload.accounts.admins) ||
    !Array.isArray(payload.accounts.teachers) ||
    !Array.isArray(payload.accounts.students)
  ) {
    throw new Error('Corrupted account storage structure.');
  }
}

export function createLocalAccountStore(storage) {
  const manager = createAsyncStorageManager(
    storage,
    AVERRA_STORAGE_KEYS.ACCOUNTS,
    createEmptyAccountPayload,
    validateAccountPayload
  );

  async function init() {
    return manager.withWriteLock(async () => {
      await manager.readRaw();
    });
  }

  async function getAllAccounts() {
    await manager.waitForIdle();
    const store = await manager.readRaw();
    return manager.cloneValue(store.accounts);
  }

  async function getAccountsByRole(role) {
    const collectionKey = ROLE_COLLECTION_KEY[role];
    if (!collectionKey) {
      throw new Error(`Unsupported account role: ${role}`);
    }
    const accounts = await getAllAccounts();
    return accounts[collectionKey];
  }

  async function findByEmail(email, role = null) {
    const targetEmail = normalizeEmail(email);
    if (!targetEmail) {
      return null;
    }

    const accounts = await getAllAccounts();
    const collections = role
      ? [accounts[ROLE_COLLECTION_KEY[role]] || []]
      : [accounts.admins, accounts.teachers, accounts.students];

    for (const list of collections) {
      const match = list.find((account) => normalizeEmail(account.email) === targetEmail);
      if (match) {
        return match;
      }
    }
    return null;
  }

  async function findByIdentifier(identifier, roleOrRoles) {
    const normalized =
      typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
    if (!normalized) {
      return null;
    }

    const roles = Array.isArray(roleOrRoles) ? roleOrRoles : [roleOrRoles];
    const accounts = await getAllAccounts();

    for (const role of roles) {
      const collectionKey = ROLE_COLLECTION_KEY[role];
      const roleIdField = ROLE_UNIQUE_ID_FIELD[role];
      if (!collectionKey || !roleIdField) {
        continue;
      }

      const list = accounts[collectionKey] || [];
      const match = list.find(
        (account) =>
          normalizeEmail(account.email) === normalized ||
          String(account[roleIdField] || '').trim().toLowerCase() === normalized
      );
      if (match) {
        return match;
      }
    }

    return null;
  }

  async function findById(id) {
    if (!id) {
      return null;
    }
    const accounts = await getAllAccounts();
    for (const list of [accounts.admins, accounts.teachers, accounts.students]) {
      const match = list.find((account) => account.id === id);
      if (match) {
        return match;
      }
    }
    return null;
  }

  async function createAccount(role, record) {
    const collectionKey = ROLE_COLLECTION_KEY[role];
    const roleIdField = ROLE_UNIQUE_ID_FIELD[role];
    if (!collectionKey || !roleIdField) {
      throw new Error(`Unsupported account role: ${role}`);
    }

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const targetEmail = normalizeEmail(record.email);
      const allLists = [
        store.accounts.admins,
        store.accounts.teachers,
        store.accounts.students,
      ];

      const duplicateEmail = allLists.some((list) =>
        list.some((item) => normalizeEmail(item.email) === targetEmail)
      );
      if (duplicateEmail) {
        const err = new Error('An account with this institutional email already exists.');
        err.code = 'DUPLICATE_EMAIL';
        throw err;
      }

      const duplicateRoleId = store.accounts[collectionKey].some(
        (item) =>
          item[roleIdField].toLowerCase() === String(record[roleIdField]).trim().toLowerCase()
      );
      if (duplicateRoleId) {
        const err = new Error(`An account with this ${roleIdField} already exists.`);
        err.code = 'DUPLICATE_ROLE_ID';
        throw err;
      }

      const clonedRecord = manager.cloneValue(record);
      store.accounts[collectionKey].push(clonedRecord);
      await manager.writeAtomically(store);
      return manager.cloneValue(clonedRecord);
    });
  }

  function normalizeStudentSequenceOptions({
    year = String(new Date().getFullYear()).slice(-2),
    series = 'a',
    domain = 'averra.edu',
  } = {}) {
    const normalizedYear =
      typeof year === 'string' || typeof year === 'number' ? String(year).trim() : '';
    if (!/^\d{2}$/.test(normalizedYear)) {
      const err = new Error('Student registration year must be 2 digits.');
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const normalizedSeries = typeof series === 'string' ? series.trim().toLowerCase() : '';
    if (!/^[a-z]$/.test(normalizedSeries)) {
      const err = new Error('Student series identifier must be a single letter (a-z).');
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const normalizedDomain = typeof domain === 'string' ? domain.trim().toLowerCase() : '';
    if (!normalizedDomain || /[\s@]/.test(normalizedDomain)) {
      const err = new Error('Invalid institutional email domain.');
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    return { normalizedYear, normalizedSeries, normalizedDomain };
  }

  function allocateNextStudentIdentity(
    store,
    { normalizedYear, normalizedSeries, normalizedDomain }
  ) {
    const counterMap = { ...(store.counters?.students || {}) };
    const allLists = [
      store.accounts.admins,
      store.accounts.teachers,
      store.accounts.students,
    ];

    function getHighestSequenceForPrefix(targetPrefix) {
      let highest = Number.isInteger(counterMap[targetPrefix]) ? counterMap[targetPrefix] : 0;
      const pattern = new RegExp(`^${targetPrefix}(\\d{4})$`, 'i');

      for (const existingStudent of store.accounts.students) {
        const match = String(existingStudent.studentId || '').trim().match(pattern);
        if (match) {
          const parsed = Number.parseInt(match[1], 10);
          if (parsed > highest) {
            highest = parsed;
          }
        }
      }

      return highest;
    }

    let currentSeries = normalizedSeries;
    let prefix = `stu${normalizedYear}${currentSeries}`;
    let nextSequence = getHighestSequenceForPrefix(prefix) + 1;
    let studentCode;
    let email;

    while (true) {
      if (nextSequence > 9999) {
        counterMap[prefix] = 9999;
        if (currentSeries === 'z') {
          const err = new Error(
            `Student ID sequence exhausted for year ${normalizedYear}.`
          );
          err.code = 'SEQUENCE_EXHAUSTED';
          throw err;
        }
        currentSeries = String.fromCharCode(currentSeries.charCodeAt(0) + 1);
        prefix = `stu${normalizedYear}${currentSeries}`;
        nextSequence = getHighestSequenceForPrefix(prefix) + 1;
        continue;
      }

      const padded = String(nextSequence).padStart(4, '0');
      studentCode = `${prefix}${padded}`;
      email = `${studentCode}@${normalizedDomain}`;

      const emailExists = allLists.some((list) =>
        list.some((item) => normalizeEmail(item.email) === email)
      );
      const idExists = store.accounts.students.some(
        (item) => String(item.studentId || '').trim().toLowerCase() === studentCode
      );

      if (!emailExists && !idExists) {
        break;
      }
      nextSequence += 1;
    }

    counterMap[prefix] = nextSequence;
    return {
      studentCode,
      email,
      initialPassword: studentCode,
      counterMap,
    };
  }

  async function previewNextStudentCredentials(options = {}) {
    const normalized = normalizeStudentSequenceOptions(options);
    await manager.waitForIdle();
    const store = await manager.readRaw();
    const { studentCode, email, initialPassword } = allocateNextStudentIdentity(
      store,
      normalized
    );
    return {
      studentId: studentCode,
      email,
      initialPassword,
    };
  }

  async function createStudentWithGeneratedId({
    name,
    year = String(new Date().getFullYear()).slice(-2),
    series = 'a',
    domain = 'averra.edu',
    status = ACCOUNT_STATUS.ACTIVE,
    hashPasswordFn,
  }) {
    if (typeof hashPasswordFn !== 'function') {
      throw new Error('hashPasswordFn is required.');
    }

    if (typeof name !== 'string' || !name.trim()) {
      const err = new Error('Student name must be a non-empty string.');
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const normalized = normalizeStudentSequenceOptions({ year, series, domain });

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const { studentCode, email, initialPassword, counterMap } =
        allocateNextStudentIdentity(store, normalized);

      const passwordHash = await hashPasswordFn(initialPassword);
      const record = createStudentRecord({
        name,
        studentId: studentCode,
        email,
        passwordHash,
        status,
        mustChangePassword: true,
      });

      store.counters = {
        ...(store.counters || {}),
        students: counterMap,
      };
      store.accounts.students.push(record);

      await manager.writeAtomically(store);
      return {
        account: manager.cloneValue(record),
        initialPassword,
      };
    });
  }

  async function updateAdminProfile(accountId, { name, email }) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const index = store.accounts.admins.findIndex((item) => item.id === accountId);
      if (index === -1) {
        return null;
      }

      const targetEmail = normalizeEmail(email);
      const allLists = [
        store.accounts.admins,
        store.accounts.teachers,
        store.accounts.students,
      ];
      const duplicateEmail = allLists.some((list) =>
        list.some(
          (item) => item.id !== accountId && normalizeEmail(item.email) === targetEmail
        )
      );
      if (duplicateEmail) {
        const err = new Error('An account with this institutional email already exists.');
        err.code = 'DUPLICATE_EMAIL';
        throw err;
      }

      const existing = manager.cloneValue(store.accounts.admins[index]);
      existing.name = String(name).trim();
      existing.email = targetEmail;
      existing.updatedAt = new Date().toISOString();

      store.accounts.admins[index] = existing;
      await manager.writeAtomically(store);
      return manager.cloneValue(existing);
    });
  }

  async function removeDemoAccounts() {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const beforeTeachers = store.accounts.teachers.length;
      const beforeStudents = store.accounts.students.length;

      store.accounts.teachers = store.accounts.teachers.filter((t) => !t.isDemo);
      store.accounts.students = store.accounts.students.filter((s) => !s.isDemo);

      const removedTeachers = beforeTeachers - store.accounts.teachers.length;
      const removedStudents = beforeStudents - store.accounts.students.length;
      if (removedTeachers > 0 || removedStudents > 0) {
        await manager.writeAtomically(store);
      }

      return { removedTeachers, removedStudents };
    });
  }

  async function updateAccount(id, updater) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      for (const collectionKey of ['admins', 'teachers', 'students']) {
        const list = store.accounts[collectionKey];
        const index = list.findIndex((item) => item.id === id);
        if (index !== -1) {
          const existing = manager.cloneValue(list[index]);
          const updated = await updater(existing);
          updated.updatedAt = new Date().toISOString();
          list[index] = updated;
          await manager.writeAtomically(store);
          return manager.cloneValue(updated);
        }
      }
      return null;
    });
  }

  return {
    init,
    getAllAccounts,
    getAccountsByRole,
    findByEmail,
    findByIdentifier,
    findById,
    createAccount,
    createStudentWithGeneratedId,
    previewNextStudentCredentials,
    updateAdminProfile,
    removeDemoAccounts,
    updateAccount,
  };
}
