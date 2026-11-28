const { AppError } = require('../middleware/errorHandler');
const {
  ACCOUNT_STATUS,
  ROLES,
  sanitizeAccount,
} = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const { tokenRevocationStore } = require('../storage/tokenRevocationStore');
const { hashPassword, verifyPassword } = require('./passwordService');
const { signAccessToken } = require('./tokenService');

// Valid bcrypt hash used for constant-time comparison when an account is not found.
const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO6q8xM8w7gY9aG1d2F3h4J5k6L7m8N9O';

const INSTITUTION_ROLES = Object.freeze([ROLES.ADMIN, ROLES.TEACHER]);

function createAuthService({
  store = accountStore,
  revocationStore = tokenRevocationStore,
} = {}) {
  async function authenticateAccount({ identifier, email, password, allowedRoles }) {
    const rawIdentifier = typeof identifier === 'string' ? identifier : email;
    const trimmedIdentifier =
      typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';

    if (!trimmedIdentifier || typeof password !== 'string' || password.length === 0) {
      throw new AppError(
        'ID or institutional email and password are required.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const account = await store.findByIdentifier(trimmedIdentifier, allowedRoles);
    const hashToCompare = account ? account.passwordHash : DUMMY_BCRYPT_HASH;
    const isPasswordValid = await verifyPassword(password, hashToCompare);

    if (!account || !isPasswordValid) {
      throw new AppError(
        'Invalid ID, email, or password.',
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
      requiresPasswordChange:
        updatedAccount.role === ROLES.TEACHER
          ? Boolean(updatedAccount.mustChangePassword)
          : false,
    };
  }

  async function loginWithRole({ identifier, email, password, expectedRole }) {
    if (!Object.values(ROLES).includes(expectedRole)) {
      throw new AppError('Invalid login role specified.', 400, 'INVALID_ROLE');
    }

    return authenticateAccount({
      identifier,
      email,
      password,
      allowedRoles: [expectedRole],
    });
  }

  async function loginInstitution({ identifier, email, password }) {
    return authenticateAccount({
      identifier,
      email,
      password,
      allowedRoles: INSTITUTION_ROLES,
    });
  }

  async function changePassword({
    accountId,
    currentPassword,
    newPassword,
    currentTokenPayload = null,
  }) {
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

    if (currentTokenPayload?.jti) {
      await revocationStore.revokeToken(
        currentTokenPayload.jti,
        currentTokenPayload.exp
      );
    }

    const token = signAccessToken(updatedAccount);

    return {
      token,
      user: sanitizeAccount(updatedAccount),
    };
  }

  async function logout(tokenPayload) {
    if (tokenPayload?.jti) {
      await revocationStore.revokeToken(tokenPayload.jti, tokenPayload.exp);
    }
    return { message: 'Logged out successfully.' };
  }

  return {
    loginWithRole,
    loginInstitution,
    changePassword,
    logout,
  };
}

const authService = createAuthService();

module.exports = {
  createAuthService,
  authService,
};
