const express = require('express');
const {
  authenticate,
  authorizeRoles,
  requirePasswordChanged,
} = require('../middleware/authMiddleware');
const { ROLES } = require('../models/accountModel');

function createTeacherRouter({
  authGuard = authenticate,
  roleGuard = authorizeRoles,
  passwordGuard = requirePasswordChanged,
} = {}) {
  const router = express.Router();

  router.use(authGuard, roleGuard(ROLES.TEACHER), passwordGuard);

  router.get('/dashboard', (req, res) => {
    res.status(200).json({
      teacher: req.user,
      message: 'Teacher dashboard access verified.',
    });
  });

  return router;
}

module.exports = {
  createTeacherRouter,
  teacherRouter: createTeacherRouter(),
};
