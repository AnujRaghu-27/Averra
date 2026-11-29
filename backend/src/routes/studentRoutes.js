const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/authMiddleware');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../models/accountModel');
const { studentService } = require('../services/studentService');

function createStudentRouter({
  service = studentService,
  authGuard = authenticate,
  roleGuard = authorizeRoles,
} = {}) {
  const router = express.Router();

  router.use(authGuard, roleGuard(ROLES.STUDENT));

  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const result = await service.getDashboard(req.user);
      res.status(200).json(result);
    })
  );

  router.get(
    '/classes',
    asyncHandler(async (req, res) => {
      const result = await service.listAvailableClasses(req.user);
      res.status(200).json(result);
    })
  );

  router.get(
    '/classes/:classId',
    asyncHandler(async (req, res) => {
      const result = await service.getClassDetails(req.user, req.params.classId);
      res.status(200).json(result);
    })
  );

  router.get(
    '/attendance-sessions/active',
    asyncHandler(async (req, res) => {
      const result = await service.getActiveSessions(req.user);
      res.status(200).json(result);
    })
  );

  router.post(
    '/attendance-sessions/:sessionId/mark',
    asyncHandler(async (req, res) => {
      const { code } = req.body || {};
      const result = await service.markAttendance(req.user, req.params.sessionId, {
        code,
      });
      res.status(201).json(result);
    })
  );

  router.get(
    '/attendance',
    asyncHandler(async (req, res) => {
      const { classId = '', status = 'all' } = req.query || {};
      const result = await service.getAttendanceHistory(req.user, {
        classId,
        status,
      });
      res.status(200).json(result);
    })
  );

  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const result = await service.getNotifications(req.user);
      res.status(200).json(result);
    })
  );

  router.post(
    '/notifications/read',
    asyncHandler(async (req, res) => {
      const { notificationIds } = req.body || {};
      const result = await service.markNotificationsRead(req.user, notificationIds);
      res.status(200).json(result);
    })
  );

  return router;
}

module.exports = {
  createStudentRouter,
  studentRouter: createStudentRouter(),
};
