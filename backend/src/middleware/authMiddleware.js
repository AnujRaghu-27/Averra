const { ACCOUNT_STATUS, sanitizeAccount } = require('../models/accountModel');
const { verifyAccessToken } = require('../services/tokenService');
const { accountStore } = require('../storage/accountStore');
const { tokenRevocationStore } = require('../storage/tokenRevocationStore');
const { AppError } = require('./errorHandler');

function createAuthMiddleware({
  store = accountStore,
  revocationStore = tokenRevocationStore,
} = {}) {
  async function authenticate(req, _res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        return next(new AppError('Authentication token required.', 401, 'AUTH_REQUIRED'));
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        return next(new AppError('Authentication token required.', 401, 'AUTH_REQUIRED'));
      }

      let decoded;
      try {
        decoded = verifyAccessToken(token);
      } catch {
        return next(new AppError('Invalid or expired session token.', 401, 'INVALID_TOKEN'));
      }

      if (decoded.jti && (await revocationStore.isRevoked(decoded.jti))) {
        return next(
          new AppError('Session has been logged out. Please log in again.', 401, 'TOKEN_REVOKED')
        );
      }

      const account = await store.findById(decoded.sub);
      if (!account) {
        return next(new AppError('Account no longer exists.', 401, 'INVALID_TOKEN'));
      }

      if (account.status !== ACCOUNT_STATUS.ACTIVE) {
        return next(
          new AppError(
            'Account is deactivated. Please contact an administrator.',
            403,
            'ACCOUNT_INACTIVE'
          )
        );
      }

      req.user = sanitizeAccount(account);
      req.auth = decoded;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  function authorizeRoles(...allowedRoles) {
    return function roleGuard(req, _res, next) {
      if (!req.user) {
        return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'));
      }
      if (!allowedRoles.includes(req.user.role)) {
        return next(
          new AppError('You do not have permission to access this resource.', 403, 'FORBIDDEN')
        );
      }
      return next();
    };
  }

  function requirePasswordChanged(req, _res, next) {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'));
    }
    if (req.user.mustChangePassword) {
      return next(
        new AppError(
          'You must change your temporary password before continuing.',
          403,
          'PASSWORD_CHANGE_REQUIRED'
        )
      );
    }
    return next();
  }

  return {
    authenticate,
    authorizeRoles,
    requirePasswordChanged,
  };
}

const { authenticate, authorizeRoles, requirePasswordChanged } = createAuthMiddleware();

module.exports = {
  createAuthMiddleware,
  authenticate,
  authorizeRoles,
  requirePasswordChanged,
};
