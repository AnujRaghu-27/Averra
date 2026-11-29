const crypto = require('crypto');
const path = require('path');
const { env } = require('../config/env');
const { createJsonFileManager } = require('./jsonFileHelper');

const CLASS_STATUS = Object.freeze({
  ACTIVE: 'active',
  ARCHIVED: 'archived',
});
const SESSION_STATUS = Object.freeze({
  ACTIVE: 'active',
  ENDED: 'ended',
});
const ATTENDANCE_MARK_STATUS = Object.freeze({
  PRESENT: 'present',
  ABSENT: 'absent',
});

const DEFAULT_ROTATION_INTERVAL_SECONDS = 30;
const MIN_ROTATION_INTERVAL_SECONDS = 2;
const MAX_ROTATION_INTERVAL_SECONDS = 300;
const MAX_STORED_NOTIFICATIONS = 500;

function getDefaultAttendanceStoragePath(accountStoragePath = env.storageFilePath) {
  return path.join(path.dirname(accountStoragePath), 'attendance.json');
}

function createEmptyAttendancePayload() {
  return {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    classes: [],
    sessions: [],
    records: [],
    notifications: [],
  };
}

function validateAttendancePayload(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray(payload.classes) ||
    !Array.isArray(payload.sessions) ||
    !Array.isArray(payload.records) ||
    !Array.isArray(payload.notifications)
  ) {
    throw new Error('Corrupted attendance storage structure.');
  }
}

function normalizeAttendanceCode(code) {
  return typeof code === 'string' ? code.trim() : '';
}

function normalizeRotationInterval(intervalSeconds) {
  if (intervalSeconds === undefined || intervalSeconds === null || intervalSeconds === '') {
    return DEFAULT_ROTATION_INTERVAL_SECONDS;
  }
  const parsed = Number.parseInt(String(intervalSeconds), 10);
  if (
    Number.isNaN(parsed) ||
    parsed < MIN_ROTATION_INTERVAL_SECONDS ||
    parsed > MAX_ROTATION_INTERVAL_SECONDS
  ) {
    const err = new Error(
      `Code rotation interval must be between ${MIN_ROTATION_INTERVAL_SECONDS} and ${MAX_ROTATION_INTERVAL_SECONDS} seconds.`
    );
    err.code = 'VALIDATION_ERROR';
    err.statusCode = 400;
    throw err;
  }
  return parsed;
}

function generateNumericOtp(previousCode = null) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (code !== previousCode) {
      return code;
    }
  }
  return String(crypto.randomInt(100000, 1000000));
}

function createStoreError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function appendNotificationsToStore(store, items) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  const now = new Date().toISOString();
  const created = items.map((item) => ({
    id: crypto.randomUUID(),
    recipientAccountId: item.recipientAccountId,
    recipientRole: item.recipientRole,
    type: item.type || 'info',
    title: String(item.title || '').trim(),
    message: String(item.message || '').trim(),
    data: item.data ? structuredClone(item.data) : null,
    read: false,
    createdAt: now,
  }));
  store.notifications.unshift(...created);
  if (store.notifications.length > MAX_STORED_NOTIFICATIONS) {
    store.notifications = store.notifications.slice(0, MAX_STORED_NOTIFICATIONS);
  }
  return created;
}

function getClassSubjectLabel(classItem) {
  return classItem?.subjectName || classItem?.name || classItem?.subject || 'Class';
}

function getClassTopicLabel(classItem) {
  if (classItem?.topic !== undefined) {
    return String(classItem.topic || '');
  }
  return String(classItem?.description || classItem?.subject || '');
}

/**
 * Advances a single active session's rotating code if codeExpiresAt has elapsed.
 * Returns true if the session was mutated.
 */
function advanceSessionIfExpired(session, nowMs = Date.now()) {
  if (!session || session.status !== SESSION_STATUS.ACTIVE) {
    return false;
  }
  const expiresMs = Date.parse(session.codeExpiresAt || '');
  if (!Number.isFinite(expiresMs) || nowMs < expiresMs) {
    return false;
  }

  const intervalMs =
    (Number.isFinite(session.rotationIntervalSeconds)
      ? session.rotationIntervalSeconds
      : DEFAULT_ROTATION_INTERVAL_SECONDS) * 1000;

  session.previousCode = session.currentCode;
  session.currentCode = generateNumericOtp(session.currentCode);
  session.codeRotatedAt = new Date(nowMs).toISOString();
  session.codeExpiresAt = new Date(nowMs + intervalMs).toISOString();
  session.rotationCount = (session.rotationCount || 0) + 1;
  session.updatedAt = session.codeRotatedAt;
  return true;
}

/**
 * JSON-backed atomic storage manager for institution-wide classes, rotating
 * attendance sessions, attendance records, and notifications.
 */
function createAttendanceStore(storageFilePath = getDefaultAttendanceStoragePath()) {
  const fileManager = createJsonFileManager(
    storageFilePath,
    createEmptyAttendancePayload,
    validateAttendancePayload
  );

  async function init() {
    return fileManager.withWriteLock(async () => {
      await fileManager.readRaw();
    });
  }

  async function getState({ syncActiveCodes = false } = {}) {
    if (!syncActiveCodes) {
      await fileManager.waitForIdle();
      return structuredClone(await fileManager.readRaw());
    }

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const nowMs = Date.now();
      let mutated = false;
      for (const session of store.sessions) {
        if (advanceSessionIfExpired(session, nowMs)) {
          mutated = true;
        }
      }
      if (mutated) {
        await fileManager.writeAtomically(store);
      }
      return structuredClone(store);
    });
  }

  async function createClass({ subjectName, topic, teacherAccountId, isDemo = false }) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const now = new Date().toISOString();

      const record = {
        id: crypto.randomUUID(),
        subjectName: subjectName.trim(),
        topic: topic.trim(),
        teacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        ...(isDemo ? { isDemo: true } : {}),
        createdAt: now,
        updatedAt: now,
      };

      store.classes.push(record);
      await fileManager.writeAtomically(store);
      return structuredClone(record);
    });
  }

  async function updateClass(classId, teacherAccountId, updater) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const index = store.classes.findIndex((item) => item.id === classId);
      if (index === -1) {
        throw createStoreError('Class not found.', 404, 'CLASS_NOT_FOUND');
      }

      const existing = store.classes[index];
      if (existing.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to manage this class.',
          403,
          'FORBIDDEN'
        );
      }

      const updated = await updater(structuredClone(existing), store);
      updated.id = existing.id;
      updated.teacherAccountId = existing.teacherAccountId;
      updated.updatedAt = new Date().toISOString();
      store.classes[index] = updated;

      await fileManager.writeAtomically(store);
      return structuredClone(updated);
    });
  }

  async function deleteClass(classId, teacherAccountId) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const targetClass = store.classes.find((item) => item.id === classId);
      if (!targetClass) {
        throw createStoreError('Class not found.', 404, 'CLASS_NOT_FOUND');
      }
      if (targetClass.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to delete this class.',
          403,
          'FORBIDDEN'
        );
      }

      const hasActiveSession = store.sessions.some(
        (s) => s.classId === classId && s.status === SESSION_STATUS.ACTIVE
      );
      if (hasActiveSession) {
        throw createStoreError(
          'End the active attendance session before deleting this class.',
          409,
          'ACTIVE_SESSION_EXISTS'
        );
      }

      store.classes = store.classes.filter((item) => item.id !== classId);
      store.sessions = store.sessions.filter((item) => item.classId !== classId);
      store.records = store.records.filter((item) => item.classId !== classId);
      store.notifications = store.notifications.filter(
        (item) => item?.data?.classId !== classId
      );

      await fileManager.writeAtomically(store);
      return {
        deletedClassId: classId,
        subjectName: getClassSubjectLabel(targetClass),
      };
    });
  }

  async function startSession({
    classId,
    teacherAccountId,
    rotationIntervalSeconds,
    activeStudentIds = [],
  }) {
    const normalizedInterval = normalizeRotationInterval(rotationIntervalSeconds);

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const targetClass = store.classes.find((item) => item.id === classId);
      if (!targetClass) {
        throw createStoreError('Class not found.', 404, 'CLASS_NOT_FOUND');
      }
      if (targetClass.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to start attendance for this class.',
          403,
          'FORBIDDEN'
        );
      }
      if (targetClass.status !== CLASS_STATUS.ACTIVE) {
        throw createStoreError(
          'Cannot start an attendance session for an archived class.',
          400,
          'CLASS_ARCHIVED'
        );
      }

      const existingActive = store.sessions.find(
        (s) => s.classId === classId && s.status === SESSION_STATUS.ACTIVE
      );
      if (existingActive) {
        throw createStoreError(
          'An attendance session is already active for this class.',
          409,
          'ACTIVE_SESSION_EXISTS'
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const initialCode = generateNumericOtp(null);

      const session = {
        id: crypto.randomUUID(),
        classId,
        teacherAccountId,
        status: SESSION_STATUS.ACTIVE,
        rotationIntervalSeconds: normalizedInterval,
        currentCode: initialCode,
        previousCode: null,
        codeRotatedAt: nowIso,
        codeExpiresAt: new Date(nowMs + normalizedInterval * 1000).toISOString(),
        rotationCount: 0,
        ...(targetClass.isDemo ? { isDemo: true } : {}),
        startedAt: nowIso,
        endedAt: null,
        updatedAt: nowIso,
      };

      store.sessions.push(session);

      const subjectLabel = getClassSubjectLabel(targetClass);
      const topicLabel = getClassTopicLabel(targetClass);
      const demoFlag = targetClass.isDemo ? { isDemo: true } : {};
      const notifications = [
        {
          recipientAccountId: teacherAccountId,
          recipientRole: 'teacher',
          type: 'session_started',
          title: 'Attendance Session Started',
          message: `Live attendance session started for ${subjectLabel}.`,
          data: { classId: targetClass.id, sessionId: session.id, ...demoFlag },
        },
        ...activeStudentIds.map((studentId) => ({
          recipientAccountId: studentId,
          recipientRole: 'student',
          type: 'session_available',
          title: 'Attendance Open',
          message: topicLabel
            ? `Attendance is open for ${subjectLabel} (${topicLabel}).`
            : `Attendance is open for ${subjectLabel}.`,
          data: { classId: targetClass.id, sessionId: session.id, ...demoFlag },
        })),
      ];
      appendNotificationsToStore(store, notifications);

      await fileManager.writeAtomically(store);
      return structuredClone(session);
    });
  }

  async function rotateSessionCodeNow(sessionId, teacherAccountId) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const session = store.sessions.find((item) => item.id === sessionId);
      if (!session) {
        throw createStoreError('Attendance session not found.', 404, 'SESSION_NOT_FOUND');
      }
      if (session.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to manage this session.',
          403,
          'FORBIDDEN'
        );
      }
      if (session.status !== SESSION_STATUS.ACTIVE) {
        throw createStoreError(
          'Cannot rotate code for an ended attendance session.',
          400,
          'SESSION_ENDED'
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const intervalMs = session.rotationIntervalSeconds * 1000;

      session.previousCode = session.currentCode;
      session.currentCode = generateNumericOtp(session.currentCode);
      session.codeRotatedAt = nowIso;
      session.codeExpiresAt = new Date(nowMs + intervalMs).toISOString();
      session.rotationCount = (session.rotationCount || 0) + 1;
      session.updatedAt = nowIso;

      await fileManager.writeAtomically(store);
      return structuredClone(session);
    });
  }

  async function endSession(sessionId, teacherAccountId, activeStudentIds = []) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const session = store.sessions.find((item) => item.id === sessionId);
      if (!session) {
        throw createStoreError('Attendance session not found.', 404, 'SESSION_NOT_FOUND');
      }
      if (session.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to end this attendance session.',
          403,
          'FORBIDDEN'
        );
      }
      if (session.status !== SESSION_STATUS.ACTIVE) {
        throw createStoreError(
          'This attendance session has already ended.',
          400,
          'SESSION_ENDED'
        );
      }

      const targetClass = store.classes.find((item) => item.id === session.classId);
      const nowIso = new Date().toISOString();

      session.status = SESSION_STATUS.ENDED;
      session.endedAt = nowIso;
      session.updatedAt = nowIso;

      // Materialize absent rows for active institution students who did not mark present.
      const markedIds = new Set(
        store.records
          .filter((r) => r.sessionId === session.id)
          .map((r) => r.studentAccountId)
      );

      for (const studentId of activeStudentIds) {
        if (!markedIds.has(studentId)) {
          store.records.push({
            id: crypto.randomUUID(),
            sessionId: session.id,
            classId: session.classId,
            studentAccountId: studentId,
            status: ATTENDANCE_MARK_STATUS.ABSENT,
            ...(targetClass?.isDemo ? { isDemo: true } : {}),
            markedAt: null,
            markedByRole: null,
            previousStatus: null,
            correctedByAccountId: null,
            correctedByName: null,
            correctionNote: null,
            correctedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }

      const subjectLabel = getClassSubjectLabel(targetClass);
      const notifications = [
        {
          recipientAccountId: teacherAccountId,
          recipientRole: 'teacher',
          type: 'session_ended',
          title: 'Attendance Session Ended',
          message: `Attendance session for ${subjectLabel} has been closed.`,
          data: { classId: session.classId, sessionId: session.id },
        },
        ...activeStudentIds
          .filter((studentId) => !markedIds.has(studentId))
          .map((studentId) => ({
            recipientAccountId: studentId,
            recipientRole: 'student',
            type: 'session_missed',
            title: 'Session Closed',
            message: `Attendance session for ${subjectLabel} closed before a mark was recorded.`,
            data: { classId: session.classId, sessionId: session.id },
          })),
      ];
      appendNotificationsToStore(store, notifications);

      await fileManager.writeAtomically(store);
      return structuredClone(session);
    });
  }

  async function markStudentAttendance({
    sessionId,
    studentAccountId,
    code,
    studentIsDemo = false,
  }) {
    const submittedCode = normalizeAttendanceCode(code);
    if (!submittedCode) {
      throw createStoreError('Attendance code is required.', 400, 'VALIDATION_ERROR');
    }

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const session = store.sessions.find((item) => item.id === sessionId);
      if (!session) {
        throw createStoreError('Attendance session not found.', 404, 'SESSION_NOT_FOUND');
      }

      const targetClass = store.classes.find((item) => item.id === session.classId);
      if (!targetClass) {
        throw createStoreError('Class not found.', 404, 'CLASS_NOT_FOUND');
      }
      if (Boolean(targetClass.isDemo) !== Boolean(studentIsDemo)) {
        throw createStoreError(
          'You do not have access to this attendance session.',
          403,
          'FORBIDDEN'
        );
      }
      if (targetClass.status !== CLASS_STATUS.ACTIVE) {
        throw createStoreError(
          'This class has been archived.',
          400,
          'CLASS_ARCHIVED'
        );
      }

      if (session.status !== SESSION_STATUS.ACTIVE) {
        throw createStoreError(
          'This attendance session has already ended.',
          400,
          'SESSION_ENDED'
        );
      }

      const existingRecord = store.records.find(
        (r) => r.sessionId === sessionId && r.studentAccountId === studentAccountId
      );
      if (existingRecord && existingRecord.status === ATTENDANCE_MARK_STATUS.PRESENT) {
        throw createStoreError(
          'Attendance has already been marked for this session.',
          409,
          'ALREADY_MARKED'
        );
      }

      const nowMs = Date.now();
      const rotated = advanceSessionIfExpired(session, nowMs);
      if (rotated) {
        await fileManager.writeAtomically(store);
      }

      if (session.previousCode && submittedCode === session.previousCode) {
        throw createStoreError(
          'This attendance code has expired. Please enter the current code.',
          400,
          'ATTENDANCE_CODE_EXPIRED'
        );
      }

      if (submittedCode !== session.currentCode) {
        throw createStoreError(
          'Invalid attendance code. Please verify the code shown by your teacher.',
          400,
          'INVALID_ATTENDANCE_CODE'
        );
      }

      const nowIso = new Date(nowMs).toISOString();
      let savedRecord;

      if (existingRecord) {
        existingRecord.status = ATTENDANCE_MARK_STATUS.PRESENT;
        existingRecord.markedAt = nowIso;
        existingRecord.markedByRole = 'student';
        existingRecord.updatedAt = nowIso;
        savedRecord = existingRecord;
      } else {
        savedRecord = {
          id: crypto.randomUUID(),
          sessionId,
          classId: session.classId,
          studentAccountId,
          status: ATTENDANCE_MARK_STATUS.PRESENT,
          ...(targetClass.isDemo ? { isDemo: true } : {}),
          markedAt: nowIso,
          markedByRole: 'student',
          previousStatus: null,
          correctedByAccountId: null,
          correctedByName: null,
          correctionNote: null,
          correctedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.records.push(savedRecord);
      }

      const subjectLabel = getClassSubjectLabel(targetClass);
      const topicLabel = getClassTopicLabel(targetClass);

      appendNotificationsToStore(store, [
        {
          recipientAccountId: studentAccountId,
          recipientRole: 'student',
          type: 'attendance_marked',
          title: 'Attendance Confirmed',
          message: `Your attendance was marked Present for ${subjectLabel}.`,
          data: { classId: targetClass.id, sessionId: session.id },
        },
      ]);

      await fileManager.writeAtomically(store);
      return {
        record: structuredClone(savedRecord),
        subjectName: subjectLabel,
        topic: topicLabel,
      };
    });
  }

  async function correctAttendanceRecord({
    sessionId,
    studentAccountId,
    status,
    teacherAccountId,
    teacherName,
    reason = '',
    studentExists = true,
  }) {
    const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    if (![ATTENDANCE_MARK_STATUS.PRESENT, ATTENDANCE_MARK_STATUS.ABSENT].includes(normalizedStatus)) {
      throw createStoreError(
        'Attendance status must be either "present" or "absent".',
        400,
        'VALIDATION_ERROR'
      );
    }

    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason || trimmedReason.length < 3) {
      throw createStoreError(
        'Please enter a brief audit reason (at least 3 characters) for this attendance correction.',
        400,
        'VALIDATION_ERROR'
      );
    }

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const session = store.sessions.find((item) => item.id === sessionId);
      if (!session) {
        throw createStoreError('Attendance session not found.', 404, 'SESSION_NOT_FOUND');
      }

      const targetClass = store.classes.find((item) => item.id === session.classId);
      if (!targetClass || targetClass.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to edit attendance records for this session.',
          403,
          'FORBIDDEN'
        );
      }

      const existingRecord = store.records.find(
        (r) => r.sessionId === sessionId && r.studentAccountId === studentAccountId
      );
      if (!existingRecord && !studentExists) {
        throw createStoreError('Student account not found.', 404, 'STUDENT_NOT_FOUND');
      }

      const nowIso = new Date().toISOString();
      const previousStatus = existingRecord?.status || ATTENDANCE_MARK_STATUS.ABSENT;
      let savedRecord;

      if (existingRecord) {
        existingRecord.previousStatus = previousStatus;
        existingRecord.status = normalizedStatus;
        existingRecord.markedByRole = 'teacher';
        if (normalizedStatus === ATTENDANCE_MARK_STATUS.PRESENT && !existingRecord.markedAt) {
          existingRecord.markedAt = nowIso;
        }
        existingRecord.correctedByAccountId = teacherAccountId;
        existingRecord.correctedByName = teacherName || 'Teacher';
        existingRecord.correctionNote = trimmedReason;
        existingRecord.correctedAt = nowIso;
        existingRecord.updatedAt = nowIso;
        savedRecord = existingRecord;
      } else {
        savedRecord = {
          id: crypto.randomUUID(),
          sessionId,
          classId: session.classId,
          studentAccountId,
          status: normalizedStatus,
          markedAt: normalizedStatus === ATTENDANCE_MARK_STATUS.PRESENT ? nowIso : null,
          markedByRole: 'teacher',
          previousStatus,
          correctedByAccountId: teacherAccountId,
          correctedByName: teacherName || 'Teacher',
          correctionNote: trimmedReason,
          correctedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
          ...(targetClass.isDemo ? { isDemo: true } : {}),
        };
        store.records.push(savedRecord);
      }

      const subjectLabel = getClassSubjectLabel(targetClass);
      appendNotificationsToStore(store, [
        {
          recipientAccountId: studentAccountId,
          recipientRole: 'student',
          type: 'attendance_corrected',
          title: 'Attendance Updated',
          message: `${teacherName || 'Your teacher'} updated your ${subjectLabel} attendance to ${normalizedStatus.toUpperCase()} (${trimmedReason}).`,
          data: { classId: targetClass.id, sessionId: session.id },
        },
      ]);

      await fileManager.writeAtomically(store);
      return structuredClone(savedRecord);
    });
  }

  async function markNotificationsRead(recipientAccountId, notificationIds = null) {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const idSet =
        Array.isArray(notificationIds) && notificationIds.length > 0
          ? new Set(notificationIds)
          : null;

      let updatedCount = 0;
      for (const note of store.notifications) {
        if (
          note.recipientAccountId === recipientAccountId &&
          !note.read &&
          (!idSet || idSet.has(note.id))
        ) {
          note.read = true;
          updatedCount += 1;
        }
      }

      if (updatedCount > 0) {
        await fileManager.writeAtomically(store);
      }

      return { updatedCount };
    });
  }

  async function clearDemoData() {
    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const demoClassIds = new Set(
        store.classes.filter((c) => c.isDemo).map((c) => c.id)
      );
      const demoSessionIds = new Set(
        store.sessions
          .filter((s) => s.isDemo || demoClassIds.has(s.classId))
          .map((s) => s.id)
      );

      const beforeCounts = {
        classes: store.classes.length,
        sessions: store.sessions.length,
        records: store.records.length,
        notifications: store.notifications.length,
      };

      store.classes = store.classes.filter((c) => !c.isDemo);
      store.sessions = store.sessions.filter(
        (s) => !s.isDemo && !demoClassIds.has(s.classId)
      );
      store.records = store.records.filter(
        (r) =>
          !r.isDemo &&
          !demoClassIds.has(r.classId) &&
          !demoSessionIds.has(r.sessionId)
      );
      store.notifications = store.notifications.filter(
        (n) => !n?.data?.isDemo && !demoClassIds.has(n?.data?.classId)
      );

      await fileManager.writeAtomically(store);
      return {
        removedClasses: beforeCounts.classes - store.classes.length,
        removedSessions: beforeCounts.sessions - store.sessions.length,
        removedRecords: beforeCounts.records - store.records.length,
      };
    });
  }

  async function seedDemoFixtures({
    demoTeacherAccountId,
    demoStudentAccountId = null,
    reset = false,
  }) {
    if (!demoTeacherAccountId) {
      return { createdClasses: 0, createdSessions: 0, createdRecords: 0 };
    }

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();

      if (reset) {
        const demoClassIds = new Set(
          store.classes.filter((c) => c.isDemo).map((c) => c.id)
        );
        const demoSessionIds = new Set(
          store.sessions
            .filter((s) => s.isDemo || demoClassIds.has(s.classId))
            .map((s) => s.id)
        );
        store.classes = store.classes.filter((c) => !c.isDemo);
        store.sessions = store.sessions.filter(
          (s) => !s.isDemo && !demoClassIds.has(s.classId)
        );
        store.records = store.records.filter(
          (r) =>
            !r.isDemo &&
            !demoClassIds.has(r.classId) &&
            !demoSessionIds.has(r.sessionId)
        );
        store.notifications = store.notifications.filter(
          (n) => !n?.data?.isDemo && !demoClassIds.has(n?.data?.classId)
        );
      }

      const existingDemoClasses = store.classes.filter(
        (c) => c.isDemo && c.teacherAccountId === demoTeacherAccountId
      );
      if (existingDemoClasses.length > 0) {
        return {
          createdClasses: 0,
          createdSessions: 0,
          createdRecords: 0,
          skipped: true,
        };
      }

      const now = Date.now();
      const isoTwoDaysAgo = new Date(now - 48 * 3600 * 1000).toISOString();
      const isoYesterday = new Date(now - 24 * 3600 * 1000).toISOString();
      const isoNow = new Date(now).toISOString();

      const dsaClass = {
        id: crypto.randomUUID(),
        subjectName: 'Data Structures & Algorithms',
        topic: 'Trees & Graph Traversal',
        teacherAccountId: demoTeacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        isDemo: true,
        createdAt: isoTwoDaysAgo,
        updatedAt: isoTwoDaysAgo,
      };
      const osClass = {
        id: crypto.randomUUID(),
        subjectName: 'Operating Systems',
        topic: 'CPU Scheduling & Deadlocks',
        teacherAccountId: demoTeacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        isDemo: true,
        createdAt: isoYesterday,
        updatedAt: isoYesterday,
      };
      const cnClass = {
        id: crypto.randomUUID(),
        subjectName: 'Computer Networks',
        topic: 'TCP Congestion Control',
        teacherAccountId: demoTeacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        isDemo: true,
        createdAt: isoNow,
        updatedAt: isoNow,
      };

      const dsaSession = {
        id: crypto.randomUUID(),
        classId: dsaClass.id,
        teacherAccountId: demoTeacherAccountId,
        status: SESSION_STATUS.ENDED,
        rotationIntervalSeconds: 30,
        currentCode: '482915',
        previousCode: null,
        codeRotatedAt: isoTwoDaysAgo,
        codeExpiresAt: isoTwoDaysAgo,
        rotationCount: 0,
        isDemo: true,
        startedAt: isoTwoDaysAgo,
        endedAt: new Date(now - 47 * 3600 * 1000).toISOString(),
        updatedAt: isoTwoDaysAgo,
      };
      const osSession = {
        id: crypto.randomUUID(),
        classId: osClass.id,
        teacherAccountId: demoTeacherAccountId,
        status: SESSION_STATUS.ENDED,
        rotationIntervalSeconds: 30,
        currentCode: '739204',
        previousCode: null,
        codeRotatedAt: isoYesterday,
        codeExpiresAt: isoYesterday,
        rotationCount: 0,
        isDemo: true,
        startedAt: isoYesterday,
        endedAt: new Date(now - 23 * 3600 * 1000).toISOString(),
        updatedAt: isoYesterday,
      };

      store.classes.push(dsaClass, osClass, cnClass);
      store.sessions.push(dsaSession, osSession);

      let createdRecords = 0;
      if (demoStudentAccountId) {
        store.records.push(
          {
            id: crypto.randomUUID(),
            sessionId: dsaSession.id,
            classId: dsaClass.id,
            studentAccountId: demoStudentAccountId,
            status: ATTENDANCE_MARK_STATUS.PRESENT,
            isDemo: true,
            markedAt: new Date(now - 47.5 * 3600 * 1000).toISOString(),
            markedByRole: 'student',
            previousStatus: null,
            correctedByAccountId: null,
            correctedByName: null,
            correctionNote: null,
            correctedAt: null,
            createdAt: isoTwoDaysAgo,
            updatedAt: isoTwoDaysAgo,
          },
          {
            id: crypto.randomUUID(),
            sessionId: osSession.id,
            classId: osClass.id,
            studentAccountId: demoStudentAccountId,
            status: ATTENDANCE_MARK_STATUS.ABSENT,
            isDemo: true,
            markedAt: null,
            markedByRole: null,
            previousStatus: null,
            correctedByAccountId: null,
            correctedByName: null,
            correctionNote: null,
            correctedAt: null,
            createdAt: isoYesterday,
            updatedAt: isoYesterday,
          }
        );
        createdRecords = 2;

        appendNotificationsToStore(store, [
          {
            recipientAccountId: demoStudentAccountId,
            recipientRole: 'student',
            type: 'attendance_marked',
            title: 'Demo Sandbox Active',
            message:
              'You are viewing isolated Demo sandbox classes (1/2 = 50% sample attendance).',
            data: { classId: dsaClass.id, isDemo: true },
          },
        ]);
      }

      appendNotificationsToStore(store, [
        {
          recipientAccountId: demoTeacherAccountId,
          recipientRole: 'teacher',
          type: 'session_ended',
          title: 'Demo Sandbox Active',
          message:
            'Sample classes ready. Start a live session in Computer Networks to test rotating OTPs.',
          data: { classId: cnClass.id, isDemo: true },
        },
      ]);

      await fileManager.writeAtomically(store);
      return {
        createdClasses: 3,
        createdSessions: 2,
        createdRecords,
        skipped: false,
      };
    });
  }

  return {
    storageFilePath,
    init,
    getState,
    createClass,
    updateClass,
    deleteClass,
    startSession,
    rotateSessionCodeNow,
    endSession,
    markStudentAttendance,
    correctAttendanceRecord,
    markNotificationsRead,
    clearDemoData,
    seedDemoFixtures,
  };
}

const attendanceStore = createAttendanceStore();

module.exports = {
  CLASS_STATUS,
  SESSION_STATUS,
  ATTENDANCE_MARK_STATUS,
  DEFAULT_ROTATION_INTERVAL_SECONDS,
  MIN_ROTATION_INTERVAL_SECONDS,
  MAX_ROTATION_INTERVAL_SECONDS,
  getClassSubjectLabel,
  getClassTopicLabel,
  getDefaultAttendanceStoragePath,
  createAttendanceStore,
  attendanceStore,
};
