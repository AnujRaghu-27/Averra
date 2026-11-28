const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../models/accountModel');
const { authService } = require('../services/authService');

function createAuthRouter({ service = authService, authGuard = authenticate } = {}) {
  const router = express.Router();

  function buildRoleLoginHandler(expectedRole) {
    return asyncHandler(async (req, res) => {
      const { identifier, email, password } = req.body || {};
      const result = await service.loginWithRole({
        identifier,
        email,
        password,
        expectedRole,
      });

      res.status(200).json(result);
    });
  }

  router.post(
    '/institution/login',
    asyncHandler(async (req, res) => {
      const { identifier, email, password } = req.body || {};
      const result = await service.loginInstitution({
        identifier,
        email,
        password,
      });

      res.status(200).json(result);
    })
  );

  router.post('/admin/login', buildRoleLoginHandler(ROLES.ADMIN));
  router.post('/teacher/login', buildRoleLoginHandler(ROLES.TEACHER));
  router.post('/student/login', buildRoleLoginHandler(ROLES.STUDENT));

  router.get(
    '/me',
    authGuard,
    asyncHandler(async (req, res) => {
      res.status(200).json({ user: req.user });
    })
  );

  router.post(
    '/change-password',
    authGuard,
    asyncHandler(async (req, res) => {
      const { currentPassword, newPassword } = req.body || {};
      const result = await service.changePassword({
        accountId: req.user.id,
        currentPassword,
        newPassword,
        currentTokenPayload: req.auth,
      });

      res.status(200).json(result);
    })
  );

  router.post(
    '/logout',
    authGuard,
    asyncHandler(async (req, res) => {
      const result = await service.logout(req.auth);
      res.status(200).json(result);
    })
  );

  return router;
}

module.exports = {
  createAuthRouter,
  authRouter: createAuthRouter(),
};
