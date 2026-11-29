const express = require('express');
const fsSync = require('fs');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const multer = require('multer');
const { authenticate, authorizeRoles } = require('../middleware/authMiddleware');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../models/accountModel');
const { adminService } = require('../services/adminService');
const { MAX_IMPORT_FILE_SIZE_BYTES } = require('../services/studentImportParser');
const { studentImportService } = require('../services/studentImportService');

const uploadTempDir = path.join(os.tmpdir(), 'averra-import-uploads');
fsSync.mkdirSync(uploadTempDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadTempDir),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, `import-${Date.now()}-${Math.random().toString(36).slice(2)}${safeExt}`);
    },
  }),
  limits: {
    fileSize: MAX_IMPORT_FILE_SIZE_BYTES,
    files: 1,
  },
});

function handleSingleImportUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) {
      return next();
    }
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(
        new AppError('Uploaded file exceeds the 10 MB limit.', 400, 'FILE_TOO_LARGE')
      );
    }
    return next(
      new AppError(err.message || 'Unable to process uploaded file.', 400, 'UPLOAD_ERROR')
    );
  });
}

function createAdminRouter({
  service = adminService,
  importService = studentImportService,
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
    '/settings',
    asyncHandler(async (req, res) => {
      const result = await service.getAdminSettings(req.user);
      res.status(200).json(result);
    })
  );

  router.patch(
    '/profile',
    asyncHandler(async (req, res) => {
      const { name, email } = req.body || {};
      const result = await service.updateAdminProfile({
        adminId: req.user.id,
        name,
        email,
      });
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

  router.post(
    '/students/import/extract',
    handleSingleImportUpload,
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new AppError(
          'Please select a CSV, DOC, DOCX, or PDF file to upload.',
          400,
          'VALIDATION_ERROR'
        );
      }

      const uploadedPath = req.file.path;
      try {
        const buffer = await fs.readFile(uploadedPath);
        const result = await importService.extractAndValidateFile({
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          buffer,
          tempFilePath: uploadedPath,
        });
        res.status(200).json(result);
      } finally {
        await fs.unlink(uploadedPath).catch(() => {});
      }
    })
  );

  router.post(
    '/students/import/validate',
    asyncHandler(async (req, res) => {
      const { records } = req.body || {};
      const result = await importService.validateRecords(records);
      res.status(200).json(result);
    })
  );

  router.post(
    '/students/import/commit',
    asyncHandler(async (req, res) => {
      const { records, idempotencyKey } = req.body || {};
      const result = await importService.commitImport({
        records,
        adminUser: req.user,
        idempotencyKey: idempotencyKey || req.headers['idempotency-key'] || null,
      });
      res.status(201).json(result);
    })
  );

  router.get(
    '/students/import/reports/:reportId',
    asyncHandler(async (req, res) => {
      const report = importService.getTemporaryReportCsv(
        req.params.reportId,
        req.user.id
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${report.fileName}"`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(report.csv);
    })
  );

  router.delete(
    '/students/import/reports/:reportId',
    asyncHandler(async (req, res) => {
      const result = importService.clearTemporaryReport(
        req.params.reportId,
        req.user.id
      );
      res.status(200).json(result);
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
