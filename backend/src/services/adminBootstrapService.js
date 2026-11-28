const { env } = require('../config/env');
const {
  ACCOUNT_STATUS,
  ROLES,
  createAdminRecord,
  sanitizeAccount,
} = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const { hashPassword } = require('./passwordService');

const PLACEHOLDER_PASSWORDS = new Set([
  'change-this-strong-initial-password',
  'admin',
  'password',
  '12345678',
]);

async function ensureInitialAdmin({
  store = accountStore,
  adminConfig = env.initialAdmin,
} = {}) {
  await store.init();

  const existingAdmins = await store.getAccountsByRole(ROLES.ADMIN);
  if (existingAdmins.length > 0) {
    return {
      created: false,
      reason: 'ADMIN_ALREADY_EXISTS',
    };
  }

  const { name, adminId, email, password } = adminConfig || {};
  if (!name || !adminId || !email || !password) {
    throw new Error(
      'Initial Admin account does not exist. Set INITIAL_ADMIN_NAME, INITIAL_ADMIN_ID, INITIAL_ADMIN_EMAIL, and INITIAL_ADMIN_PASSWORD in backend/.env.'
    );
  }

  if (password.length < 8 || PLACEHOLDER_PASSWORDS.has(password)) {
    throw new Error(
      'INITIAL_ADMIN_PASSWORD must be at least 8 characters and must not use a placeholder value.'
    );
  }

  const passwordHash = await hashPassword(password);
  const adminRecord = createAdminRecord({
    name,
    adminId,
    email,
    passwordHash,
    status: ACCOUNT_STATUS.ACTIVE,
  });

  const savedAdmin = await store.createAccount(ROLES.ADMIN, adminRecord);
  return {
    created: true,
    admin: sanitizeAccount(savedAdmin),
  };
}

module.exports = {
  ensureInitialAdmin,
};
