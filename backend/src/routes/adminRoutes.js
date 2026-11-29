const express = require('express');
const { authenticate, authorizeRoles } = require('../middleware/authMiddleware');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../models/accountModel');
const { adminService } = require('../services/adminService');

function createAdminRouter({
  service = adminService,
  authGuard = authenticate,
  roleGuard = authorizeRoles,
} = {}) {
  const router = express.Router();

  // Every Admin endpoint enforces valid JWT authentication + verified Admin role on the backend.
  router.use(authGuard, roleGuard(ROLES.ADMIN));

  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const result = await service.getDashboardSummary(req.user);
      res.status(200).json(result);
    })
  );

  router.get(
    '/accounts',
    asyncHandler(async (req, res) => {
      const { role } = req.query || {};
      const result = await service.listAccounts({ role: role || null });
      res.status(200).json(result);
    })
  );

  router.post(
    '/accounts',
    asyncHandler(async (req, res) => {
      const { role, name, roleId, teacherId, studentId, email, password, year, series } =
        req.body || {};
      const resolvedRoleId = roleId ?? teacherId ?? studentId;
      const result = await service.createManagedAccount({
        role,
        name,
        roleId: resolvedRoleId,
        email,
        password,
        year,
        series,
      });
      res.status(201).json(result);
    })
  );

  router.patch(
    '/accounts/:id/status',
    asyncHandler(async (req, res) => {
      const { status } = req.body || {};
      const result = await service.updateAccountStatus({
        accountId: req.params.id,
        status,
      });
      res.status(200).json(result);
    })
  );

  router.post(
    '/accounts/:id/reset-password',
    asyncHandler(async (req, res) => {
      const { newPassword } = req.body || {};
      const result = await service.resetAccountPassword({
        accountId: req.params.id,
        newPassword,
      });
      res.status(200).json(result);
    })
  );

  router.get(
    '/teachers',
    asyncHandler(async (req, res) => {
      const { search = '', status = 'all' } = req.query || {};
      const result = await service.listTeachers({ search, status });
      res.status(200).json(result);
    })
  );

  router.post(
    '/teachers',
    asyncHandler(async (req, res) => {
      const { name, teacherId, roleId, email, password } = req.body || {};
      const result = await service.createTeacher({
        name,
        teacherId: teacherId ?? roleId,
        email,
        password,
      });
      res.status(201).json(result);
    })
  );

  router.get(
    '/teachers/:id',
    asyncHandler(async (req, res) => {
      const result = await service.getTeacherById(req.params.id);
      res.status(200).json(result);
    })
  );

  router.patch(
    '/teachers/:id/activate',
    asyncHandler(async (req, res) => {
      const result = await service.updateAccountStatus({
        accountId: req.params.id,
        status: 'active',
        expectedRole: ROLES.TEACHER,
      });
      res.status(200).json(result);
    })
  );

  router.patch(
    '/teachers/:id/deactivate',
    asyncHandler(async (req, res) => {
      const result = await service.updateAccountStatus({
        accountId: req.params.id,
        status: 'inactive',
        expectedRole: ROLES.TEACHER,
      });
      res.status(200).json(result);
    })
  );

  router.post(
    '/teachers/:id/reset-password',
    asyncHandler(async (req, res) => {
      const { newPassword } = req.body || {};
      const result = await service.resetAccountPassword({
        accountId: req.params.id,
        newPassword,
        expectedRole: ROLES.TEACHER,
      });
      res.status(200).json(result);
    })
  );

  router.get(
    '/students',
    asyncHandler(async (req, res) => {
      const { search = '', status = 'all', page = '1', limit = '25' } = req.query || {};
      const result = await service.listStudents({ search, status, page, limit });
      res.status(200).json(result);
    })
  );

  router.post(
    '/students',
    asyncHandler(async (req, res) => {
      const { name, year, series } = req.body || {};
      const result = await service.createStudent({
        name,
        year,
        series,
      });
      res.status(201).json(result);
    })
  );

  router.get(
    '/students/:id',
    asyncHandler(async (req, res) => {
      const result = await service.getStudentById(req.params.id);
      res.status(200).json(result);
    })
  );

  router.patch(
    '/students/:id/activate',
    asyncHandler(async (req, res) => {
      const result = await service.updateAccountStatus({
        accountId: req.params.id,
        status: 'active',
        expectedRole: ROLES.STUDENT,
      });
      res.status(200).json(result);
    })
  );

  router.patch(
    '/students/:id/deactivate',
    asyncHandler(async (req, res) => {
      const result = await service.updateAccountStatus({
        accountId: req.params.id,
        status: 'inactive',
        expectedRole: ROLES.STUDENT,
      });
      res.status(200).json(result);
    })
  );

  router.post(
    '/students/:id/reset-password',
    asyncHandler(async (req, res) => {
      const result = await service.resetStudentPassword(req.params.id);
      res.status(200).json(result);
    })
  );

  return router;
}

module.exports = {
  createAdminRouter,
  adminRouter: createAdminRouter(),
};
