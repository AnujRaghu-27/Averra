const { AppError } = require('../middleware/errorHandler');
const {
  ACCOUNT_STATUS,
  ROLES,
  normalizeEmail,
  sanitizeAccount,
} = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const { hashPassword, verifyPassword } = require('./passwordService');
const { signAccessToken } = require('./tokenService');

// Valid bcrypt hash used for constant-time comparison when an account is not found.
const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO6q8xM8w7gY9aG1d2F3h4J5k6L7m8N9O';

function createAuthService({ store = accountStore } = {}) {
  async function loginWithRole({ email, password, expectedRole }) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail || typeof password !== 'string' || password.length === 0) {
      throw new AppError(
        'Institutional email and password are required.',
        400,
        'VALIDATION_ERROR'
      );
    }

    if (!Object.values(ROLES).includes(expectedRole)) {
      throw new AppError('Invalid login role specified.', 400, 'INVALID_ROLE');
    }

    const account = await store.findByEmail(normalizedEmail, expectedRole);
    const hashToCompare = account ? account.passwordHash : DUMMY_BCRYPT_HASH;
    const isPasswordValid = await verifyPassword(password, hashToCompare);

    if (!account || !isPasswordValid) {
      throw new AppError(
        'Invalid institutional email or password.',
        401,
        'INVALID_CREDENTIALS'
      );
    }

    if (account.status !== ACCOUNT_STATUS.ACTIVE) {
      throw new AppError(
        'Account is deactivated. Please contact an administrator.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    const updatedAccount = await store.updateAccount(account.id, (existing) => ({
      ...existing,
      lastLoginAt: new Date().toISOString(),
    }));

    const token = signAccessToken(updatedAccount);

    return {
      token,
      user: sanitizeAccount(updatedAccount),
      requiresPasswordChange: Boolean(updatedAccount.mustChangePassword),
    };
  }

  async function changePassword({ accountId, currentPassword, newPassword }) {
    if (
      typeof currentPassword !== 'string' ||
      currentPassword.length === 0 ||
      typeof newPassword !== 'string' ||
      newPassword.length < 8
    ) {
      throw new AppError(
        'Current password and a new password of at least 8 characters are required.',
        400,
        'VALIDATION_ERROR'
      );
    }

    if (currentPassword === newPassword) {
      throw new AppError(
        'New password must differ from the current password.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const account = await store.findById(accountId);
    if (!account) {
      throw new AppError('Account not found.', 404, 'ACCOUNT_NOT_FOUND');
    }

    if (account.status !== ACCOUNT_STATUS.ACTIVE) {
      throw new AppError(
        'Account is deactivated. Please contact an administrator.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    const matchesCurrent = await verifyPassword(currentPassword, account.passwordHash);
    if (!matchesCurrent) {
      throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS');
    }

    const nextHash = await hashPassword(newPassword);
    const updatedAccount = await store.updateAccount(account.id, (existing) => ({
      ...existing,
      passwordHash: nextHash,
      mustChangePassword: false,
      passwordChangedAt: new Date().toISOString(),
    }));

    const token = signAccessToken(updatedAccount);

    return {
      token,
      user: sanitizeAccount(updatedAccount),
    };
  }

  return {
    loginWithRole,
    changePassword,
  };
}

const authService = createAuthService();

module.exports = {
  createAuthService,
  authService,
};
