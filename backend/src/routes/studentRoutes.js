const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/authMiddleware');
const { ROLES } = require('../models/accountModel');

function createStudentRouter({
  authGuard = authenticate,
  roleGuard = authorizeRoles,
} = {}) {
  const router = express.Router();

  router.use(authGuard, roleGuard(ROLES.STUDENT));

  router.get('/dashboard', (req, res) => {
    res.status(200).json({
      student: req.user,
      message: 'Student dashboard access verified.',
    });
  });

  return router;
}

module.exports = {
  createStudentRouter,
  studentRouter: createStudentRouter(),
};
