const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/authMiddleware');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../models/accountModel');
const { teacherService } = require('../services/teacherService');

function createTeacherRouter({
  service = teacherService,
  authGuard = authenticate,
  roleGuard = authorizeRoles,
} = {}) {
  const router = express.Router();

  router.use(authGuard, roleGuard(ROLES.TEACHER));

  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const result = await service.getDashboardSummary(req.user);
      res.status(200).json(result);
    })
  );

  router.get(
    '/classes',
    asyncHandler(async (req, res) => {
      const { status = 'all', search = '' } = req.query || {};
      const result = await service.listClasses(req.user, { status, search });
      res.status(200).json(result);
    })
  );

  router.post(
    '/classes',
    asyncHandler(async (req, res) => {
      const result = await service.createClass(req.user, req.body || {});
      res.status(201).json(result);
    })
  );

  router.get(
    '/classes/:classId',
    asyncHandler(async (req, res) => {
      const result = await service.getClassDetails(req.user, req.params.classId);
      res.status(200).json(result);
    })
  );

  router.patch(
    '/classes/:classId',
    asyncHandler(async (req, res) => {
      const result = await service.updateClass(
        req.user,
        req.params.classId,
        req.body || {}
      );
      res.status(200).json(result);
    })
  );

  router.delete(
    '/classes/:classId',
    asyncHandler(async (req, res) => {
      const result = await service.deleteClass(req.user, req.params.classId);
      res.status(200).json(result);
    })
  );

  router.post(
    '/classes/:classId/sessions',
    asyncHandler(async (req, res) => {
      const { rotationIntervalSeconds } = req.body || {};
      const result = await service.startAttendanceSession(
        req.user,
        req.params.classId,
        { rotationIntervalSeconds }
      );
      res.status(201).json(result);
    })
  );

  router.get(
    '/classes/:classId/reports',
    asyncHandler(async (req, res) => {
      const { format = 'json' } = req.query || {};
      const result = await service.getClassAttendanceReport(
        req.user,
        req.params.classId,
        { format }
      );

      if (String(format).toLowerCase() === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${result.fileName}"`
        );
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).send(result.csv);
        return;
      }

      res.status(200).json(result);
    })
  );

  router.get(
    '/attendance-sessions/:sessionId',
    asyncHandler(async (req, res) => {
      const result = await service.getSessionDetails(req.user, req.params.sessionId);
      res.status(200).json(result);
    })
  );

  router.post(
    '/attendance-sessions/:sessionId/rotate',
    asyncHandler(async (req, res) => {
      const result = await service.rotateSessionCode(req.user, req.params.sessionId);
      res.status(200).json(result);
    })
  );

  router.post(
    '/attendance-sessions/:sessionId/end',
    asyncHandler(async (req, res) => {
      const result = await service.endAttendanceSession(req.user, req.params.sessionId);
      res.status(200).json(result);
    })
  );

  router.patch(
    '/attendance-sessions/:sessionId/records/:studentId',
    asyncHandler(async (req, res) => {
      const { status, reason } = req.body || {};
      const result = await service.correctAttendanceRecord(
        req.user,
        req.params.sessionId,
        req.params.studentId,
        { status, reason }
      );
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
  createTeacherRouter,
  teacherRouter: createTeacherRouter(),
};
