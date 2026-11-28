const { env } = require('../config/env');
const { ROLES, normalizeEmail } = require('../models/accountModel');
const { createJsonFileManager } = require('./jsonFileHelper');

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

function createEmptyStorePayload() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    accounts: {
      admins: [],
      teachers: [],
      students: [],
    },
  };
}

function validateStorePayload(payload) {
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

function createAccountStore(storageFilePath = env.storageFilePath) {
  const fileManager = createJsonFileManager(
    storageFilePath,
    createEmptyStorePayload,
    validateStorePayload
  );

  async function init() {
    return fileManager.withWriteLock(async () => {
      await fileManager.readRaw();
    });
  }

  async function getAllAccounts() {
    await fileManager.waitForIdle();
    const store = await fileManager.readRaw();
    return structuredClone(store.accounts);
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

  /**
   * Finds an account by either institutional email or role-specific ID (e.g. adminId, teacherId)
   * across one role or an array of allowed roles.
   */
  async function findByIdentifier(identifier, roleOrRoles) {
    const normalized = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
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

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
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

      const clonedRecord = structuredClone(record);
      store.accounts[collectionKey].push(clonedRecord);
      await fileManager.writeAtomically(store);
      return structuredClone(clonedRecord);
    });
  }

  async function updateAccount(id, updater) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const collections = [
        store.accounts.admins,
        store.accounts.teachers,
        store.accounts.students,
      ];

      for (const list of collections) {
        const index = list.findIndex((item) => item.id === id);
        if (index !== -1) {
          const existing = structuredClone(list[index]);
          const updated = await updater(existing);
          updated.id = existing.id;
          updated.role = existing.role;
          updated.updatedAt = new Date().toISOString();

          list[index] = updated;
          await fileManager.writeAtomically(store);
          return structuredClone(updated);
        }
      }

      return null;
    });
  }

  return {
    storageFilePath,
    init,
    getAllAccounts,
    getAccountsByRole,
    findByEmail,
    findByIdentifier,
    findById,
    createAccount,
    updateAccount,
  };
}

const accountStore = createAccountStore();

module.exports = {
  createAccountStore,
  accountStore,
};
