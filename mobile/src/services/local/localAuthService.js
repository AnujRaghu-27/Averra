import {
  AVERRA_STORAGE_KEYS,
} from './asyncStorageClient.js';
import {
  generateUuid,
  hashLocalPassword,
  signLocalToken,
  verifyLocalPassword,
  verifyLocalToken,
} from './localCrypto.js';
import {
  ACCOUNT_STATUS,
  ApiError,
  ROLES,
  sanitizeAccount,
} from './localModels.js';

const DUMMY_PASSWORD_HASH =
  'sha256i$1500$00112233445566778899aabbccddeeff$00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const INSTITUTION_ROLES = Object.freeze([ROLES.ADMIN, ROLES.TEACHER]);

export function createLocalAuthService({
  storage,
  store,
  revocationStore,
}) {
  let cachedSecret = null;

  async function getSigningSecret() {
    if (cachedSecret) {
      return cachedSecret;
    }
    const existing = await storage.getItem(AVERRA_STORAGE_KEYS.SESSION_SECRET);
    if (existing && String(existing).trim().length >= 32) {
      cachedSecret = String(existing).trim();
      return cachedSecret;
    }
    const generated = `${generateUuid()}-${generateUuid()}`;
    await storage.setItem(AVERRA_STORAGE_KEYS.SESSION_SECRET, generated);
    cachedSecret = generated;
    return cachedSecret;
  }

  async function authenticateToken(token, allowedRoles = null) {
    if (!token || typeof token !== 'string') {
      throw new ApiError('Authentication token is required.', {
        status: 401,
        code: 'INVALID_TOKEN',
      });
    }

    const secret = await getSigningSecret();
    let payload;
    try {
      payload = verifyLocalToken(token, secret);
    } catch {
      throw new ApiError('Invalid or expired session token.', {
        status: 401,
        code: 'INVALID_TOKEN',
      });
    }

    const revoked = await revocationStore.isTokenRevoked(payload.jti);
    if (revoked) {
      throw new ApiError('Session has been logged out or revoked.', {
        status: 401,
        code: 'TOKEN_REVOKED',
      });
    }

    const account = await store.findById(payload.sub);
    if (!account) {
      throw new ApiError('Account no longer exists.', {
        status: 401,
        code: 'INVALID_TOKEN',
      });
    }

    if (account.status !== ACCOUNT_STATUS.ACTIVE) {
      throw new ApiError(
        'Account is deactivated. Please contact an administrator.',
        {
          status: 403,
          code: 'ACCOUNT_INACTIVE',
        }
      );
    }

    if (Array.isArray(allowedRoles) && !allowedRoles.includes(account.role)) {
      throw new ApiError(
        'You do not have permission to access this resource.',
        {
          status: 403,
          code: 'FORBIDDEN',
        }
      );
    }

    return {
      user: account,
      sanitizedUser: sanitizeAccount(account),
      tokenPayload: payload,
    };
  }

  async function authenticateAccount({ identifier, email, password, allowedRoles }) {
    const rawIdentifier = typeof identifier === 'string' ? identifier : email;
    const trimmedIdentifier =
      typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';

    if (!trimmedIdentifier || typeof password !== 'string' || password.length === 0) {
      throw new ApiError(
        'ID or institutional email and password are required.',
        { status: 400, code: 'VALIDATION_ERROR' }
      );
    }

    const account = await store.findByIdentifier(trimmedIdentifier, allowedRoles);
    const hashToCompare = account ? account.passwordHash : DUMMY_PASSWORD_HASH;
    const isPasswordValid = await verifyLocalPassword(password, hashToCompare);

    if (!account || !isPasswordValid) {
      throw new ApiError('Invalid ID, email, or password.', {
        status: 401,
        code: 'INVALID_CREDENTIALS',
      });
    }

    if (account.status !== ACCOUNT_STATUS.ACTIVE) {
      throw new ApiError(
        'Account is deactivated. Please contact an administrator.',
        { status: 403, code: 'ACCOUNT_INACTIVE' }
      );
    }

    const updatedAccount = await store.updateAccount(account.id, (existing) => ({
      ...existing,
      lastLoginAt: new Date().toISOString(),
    }));

    const secret = await getSigningSecret();
    const token = signLocalToken(updatedAccount, secret);

    return {
      token,
      user: sanitizeAccount(updatedAccount),
      requiresPasswordChange: false,
    };
  }

  async function loginWithRole({ identifier, email, password, expectedRole }) {
    if (!Object.values(ROLES).includes(expectedRole)) {
      throw new ApiError('Invalid login role specified.', {
        status: 400,
        code: 'INVALID_ROLE',
      });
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

  async function changePassword(token, { currentPassword, newPassword }) {
    const { user, tokenPayload } = await authenticateToken(token);

    if (
      typeof currentPassword !== 'string' ||
      currentPassword.length === 0 ||
      typeof newPassword !== 'string' ||
      newPassword.length < 8
    ) {
      throw new ApiError(
        'Current password and a new password of at least 8 characters are required.',
        { status: 400, code: 'VALIDATION_ERROR' }
      );
    }

    if (currentPassword === newPassword) {
      throw new ApiError(
        'New password must differ from the current password.',
        { status: 400, code: 'VALIDATION_ERROR' }
      );
    }

    const matchesCurrent = await verifyLocalPassword(
      currentPassword,
      user.passwordHash
    );
    if (!matchesCurrent) {
      throw new ApiError('Current password is incorrect.', {
        status: 401,
        code: 'INVALID_CREDENTIALS',
      });
    }

    const nextHash = await hashLocalPassword(newPassword);
    const updatedAccount = await store.updateAccount(user.id, (existing) => ({
      ...existing,
      passwordHash: nextHash,
      mustChangePassword: false,
      passwordChangedAt: new Date().toISOString(),
    }));

    if (tokenPayload?.jti) {
      await revocationStore.revokeToken(tokenPayload.jti, tokenPayload.exp);
    }

    const secret = await getSigningSecret();
    const freshToken = signLocalToken(updatedAccount, secret);

    return {
      token: freshToken,
      user: sanitizeAccount(updatedAccount),
    };
  }

  async function logout(token) {
    if (token) {
      try {
        const secret = await getSigningSecret();
        const payload = verifyLocalToken(token, secret);
        if (payload?.jti) {
          await revocationStore.revokeToken(payload.jti, payload.exp);
        }
      } catch {
        // Logout of an invalid/expired token completes cleanly locally
      }
    }
    return { message: 'Logged out successfully.' };
  }

  return {
    authenticateToken,
    loginWithRole,
    loginInstitution,
    changePassword,
    logout,
  };
}
