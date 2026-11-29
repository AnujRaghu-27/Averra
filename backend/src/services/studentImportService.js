const crypto = require('crypto');
const { AppError } = require('../middleware/errorHandler');
const { ACCOUNT_STATUS, ROLES } = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const { hashPassword } = require('./passwordService');
const { extractStudentsFromFile } = require('./studentImportParser');

const REPORT_TTL_MS = 15 * 60 * 1000; // 15 minutes ephemeral in-memory retention
const COMMIT_CACHE_TTL_MS = 10 * 60 * 1000;

const VALIDATION_STATUS = Object.freeze({
  VALID: 'valid',
  INVALID: 'invalid',
  DUPLICATE: 'duplicate',
});

function normalizeStudentName(name) {
  return String(name || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatImportReportCsv(rows) {
  const headers = [
    'Row Number',
    'Student Full Name',
    'Student ID',
    'Institutional Email',
    'Initial Password',
    'Import Status',
    'Failure Reason',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.rowNumber,
        row.name,
        row.studentId || '',
        row.email || '',
        row.initialPassword || '',
        row.importStatus,
        row.failureReason || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function createStudentImportService({ store = accountStore } = {}) {
  const reportStore = new Map();
  const commitCache = new Map();

  function saveTemporaryReport(adminId, rows) {
    const reportId = crypto.randomUUID();
    const timer = setTimeout(() => {
      reportStore.delete(reportId);
    }, REPORT_TTL_MS);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    reportStore.set(reportId, {
      adminId,
      createdAt: Date.now(),
      rows,
      timer,
    });

    return reportId;
  }

  function clearTemporaryReport(reportId, adminId) {
    const existing = reportStore.get(reportId);
    if (!existing) {
      return { cleared: false };
    }
    if (existing.adminId !== adminId) {
      throw new AppError(
        'You do not have permission to clear this import report.',
        403,
        'FORBIDDEN'
      );
    }
    clearTimeout(existing.timer);
    reportStore.delete(reportId);
    return { cleared: true };
  }

  function getTemporaryReportCsv(reportId, adminId) {
    const existing = reportStore.get(reportId);
    if (!existing) {
      throw new AppError(
        'Import report was not found or has expired.',
        404,
        'REPORT_NOT_FOUND'
      );
    }
    if (existing.adminId !== adminId) {
      throw new AppError(
        'You do not have permission to access this import report.',
        403,
        'FORBIDDEN'
      );
    }
    return {
      fileName: `averra-student-import-report-${new Date(existing.createdAt)
        .toISOString()
        .slice(0, 10)}.csv`,
      csv: formatImportReportCsv(existing.rows),
    };
  }

  async function validateRecords(rawRecords) {
    if (!Array.isArray(rawRecords)) {
      throw new AppError('Records must be provided as an array.', 400, 'VALIDATION_ERROR');
    }

    const existingStudents = await store.getAccountsByRole(ROLES.STUDENT);
    const existingNames = new Set(
      existingStudents.map((item) => normalizeStudentName(item.name).toLowerCase()).filter(Boolean)
    );
    const existingIdentifiers = new Set();
    for (const stu of existingStudents) {
      if (stu.studentId) {
        existingIdentifiers.add(String(stu.studentId).trim().toLowerCase());
      }
      if (stu.email) {
        existingIdentifiers.add(String(stu.email).trim().toLowerCase());
      }
    }

    const seenUploadNames = new Set();
    const validatedRecords = [];

    for (let i = 0; i < rawRecords.length; i += 1) {
      const item = rawRecords[i] || {};
      const rowNumber =
        Number.isInteger(item.rowNumber) && item.rowNumber > 0 ? item.rowNumber : i + 1;
      const normalizedName = normalizeStudentName(item.name);
      const lowerName = normalizedName.toLowerCase();
      const rawText = typeof item.rawText === 'string' ? item.rawText : normalizedName;
      const removed = Boolean(item.removed);
      const selected = removed ? false : item.selected !== false;

      let validationStatus = VALIDATION_STATUS.VALID;
      let errorMessage = null;

      if (removed) {
        validationStatus = VALIDATION_STATUS.INVALID;
        errorMessage = 'Removed by Admin.';
      } else if (!normalizedName) {
        validationStatus = VALIDATION_STATUS.INVALID;
        errorMessage = 'Student full name is required.';
      } else if (normalizedName.length < 2) {
        validationStatus = VALIDATION_STATUS.INVALID;
        errorMessage = 'Student name must be at least 2 characters.';
      } else if (normalizedName.length > 100) {
        validationStatus = VALIDATION_STATUS.INVALID;
        errorMessage = 'Student name cannot exceed 100 characters.';
      } else if (
        !/[a-zA-Z]/.test(normalizedName) ||
        /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFD]/.test(normalizedName) ||
        /[<>{}\[\];]/.test(normalizedName)
      ) {
        validationStatus = VALIDATION_STATUS.INVALID;
        errorMessage = 'Student name contains invalid or unreadable characters.';
      } else if (seenUploadNames.has(lowerName)) {
        validationStatus = VALIDATION_STATUS.DUPLICATE;
        errorMessage = 'Duplicate student in uploaded file.';
      } else if (
        existingNames.has(lowerName) ||
        existingIdentifiers.has(lowerName)
      ) {
        validationStatus = VALIDATION_STATUS.DUPLICATE;
        errorMessage = 'A student account with this name already exists in the system.';
      }

      if (
        !removed &&
        lowerName &&
        validationStatus === VALIDATION_STATUS.VALID
      ) {
        seenUploadNames.add(lowerName);
      }

      validatedRecords.push({
        id: typeof item.id === 'string' && item.id ? item.id : `row-${rowNumber}-${i}`,
        rowNumber,
        name: normalizedName,
        rawText,
        selected: validationStatus === VALIDATION_STATUS.VALID ? selected : false,
        removed,
        validationStatus,
        errorMessage,
      });
    }

    const activeRows = validatedRecords.filter((row) => !row.removed);
    const summary = {
      totalDetected: activeRows.length,
      validCount: activeRows.filter((row) => row.validationStatus === VALIDATION_STATUS.VALID).length,
      invalidCount: activeRows.filter((row) => row.validationStatus === VALIDATION_STATUS.INVALID).length,
      duplicateCount: activeRows.filter((row) => row.validationStatus === VALIDATION_STATUS.DUPLICATE).length,
    };

    return { records: validatedRecords, summary };
  }

  async function extractAndValidateFile({
    originalName,
    mimeType,
    buffer,
    tempFilePath = null,
  }) {
    const extracted = await extractStudentsFromFile({
      originalName,
      mimeType,
      buffer,
      tempFilePath,
    });

    const validated = await validateRecords(extracted.records);
    return {
      fileName: extracted.fileName,
      fileType: extracted.fileType,
      extractMethod: extracted.extractMethod,
      usedOcr: extracted.usedOcr,
      records: validated.records,
      summary: validated.summary,
    };
  }

  async function commitImport({
    records,
    adminUser,
    idempotencyKey = null,
  }) {
    if (!Array.isArray(records) || records.length === 0) {
      throw new AppError(
        'No student records were submitted for import.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const cacheKey =
      typeof idempotencyKey === 'string' && idempotencyKey.trim()
        ? `${adminUser.id}:${idempotencyKey.trim()}`
        : null;

    if (cacheKey && commitCache.has(cacheKey)) {
      return commitCache.get(cacheKey);
    }

    const { records: revalidated } = await validateRecords(records);

    const successful = [];
    const failed = [];
    const skipped = [];
    const reportRows = [];

    for (const row of revalidated) {
      if (row.removed) {
        continue;
      }

      if (!row.selected) {
        const reason = row.errorMessage || 'Excluded or failed validation.';
        skipped.push({
          rowNumber: row.rowNumber,
          name: row.name,
          reason,
        });
        reportRows.push({
          rowNumber: row.rowNumber,
          name: row.name,
          studentId: '',
          email: '',
          initialPassword: '',
          importStatus: 'Skipped',
          failureReason: reason,
        });
        continue;
      }

      if (row.validationStatus !== VALIDATION_STATUS.VALID) {
        const reason = row.errorMessage || 'Record failed validation.';
        skipped.push({
          rowNumber: row.rowNumber,
          name: row.name,
          reason,
        });
        reportRows.push({
          rowNumber: row.rowNumber,
          name: row.name,
          studentId: '',
          email: '',
          initialPassword: '',
          importStatus: 'Skipped',
          failureReason: reason,
        });
        continue;
      }

      try {
        const { account, initialPassword } = await store.createStudentWithGeneratedId({
          name: row.name,
          status: ACCOUNT_STATUS.ACTIVE,
          hashPasswordFn: hashPassword,
        });

        successful.push({
          rowNumber: row.rowNumber,
          id: account.id,
          name: account.name,
          studentId: account.studentId,
          email: account.email,
          initialPassword,
        });
        reportRows.push({
          rowNumber: row.rowNumber,
          name: account.name,
          studentId: account.studentId,
          email: account.email,
          initialPassword,
          importStatus: 'Success',
          failureReason: '',
        });
      } catch (error) {
        const reason = error?.message || 'Failed to create Student account.';
        failed.push({
          rowNumber: row.rowNumber,
          name: row.name,
          reason,
        });
        reportRows.push({
          rowNumber: row.rowNumber,
          name: row.name,
          studentId: '',
          email: '',
          initialPassword: '',
          importStatus: 'Failed',
          failureReason: reason,
        });
      }
    }

    const reportId = saveTemporaryReport(adminUser.id, reportRows);

    const payload = {
      reportId,
      summary: {
        totalDetected: revalidated.filter((r) => !r.removed).length,
        importedCount: successful.length,
        failedCount: failed.length,
        skippedCount: skipped.length,
      },
      successful,
      failed,
      skipped,
    };

    if (cacheKey) {
      const timer = setTimeout(() => commitCache.delete(cacheKey), COMMIT_CACHE_TTL_MS);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
      commitCache.set(cacheKey, payload);
    }

    return payload;
  }

  return {
    extractAndValidateFile,
    validateRecords,
    commitImport,
    getTemporaryReportCsv,
    clearTemporaryReport,
  };
}

const studentImportService = createStudentImportService();

module.exports = {
  VALIDATION_STATUS,
  createStudentImportService,
  studentImportService,
  formatImportReportCsv,
};
