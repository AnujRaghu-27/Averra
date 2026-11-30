import {
  AVERRA_STORAGE_KEYS,
  createAsyncStorageManager,
} from './asyncStorageClient.js';
import { generateUuid, randomIntRange } from './localCrypto.js';

export const CLASS_STATUS = Object.freeze({
  ACTIVE: 'active',
  ARCHIVED: 'archived',
});

export const SESSION_STATUS = Object.freeze({
  ACTIVE: 'active',
  ENDED: 'ended',
});

export const ATTENDANCE_MARK_STATUS = Object.freeze({
  PRESENT: 'present',
  ABSENT: 'absent',
});

export const DEFAULT_ROTATION_INTERVAL_SECONDS = 30;
export const MIN_ROTATION_INTERVAL_SECONDS = 2;
export const MAX_ROTATION_INTERVAL_SECONDS = 300;
const MAX_STORED_NOTIFICATIONS = 500;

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
    const code = String(randomIntRange(100000, 1000000));
    if (code !== previousCode) {
      return code;
    }
  }
  return String(randomIntRange(100000, 1000000));
}

function createStoreError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export function getClassSubjectLabel(classItem) {
  return classItem?.subjectName || classItem?.name || classItem?.subject || 'Class';
}

export function getClassTopicLabel(classItem) {
  if (classItem?.topic !== undefined) {
    return String(classItem.topic || '');
  }
  return String(classItem?.description || classItem?.subject || '');
}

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

export function createLocalAttendanceStore(storage, { nowFn = () => Date.now() } = {}) {
  const manager = createAsyncStorageManager(
    storage,
    AVERRA_STORAGE_KEYS.ATTENDANCE,
    createEmptyAttendancePayload,
    validateAttendancePayload
  );

  function appendNotificationsToStore(store, items) {
    if (!Array.isArray(items) || items.length === 0) {
      return [];
    }
    const nowIso = new Date(nowFn()).toISOString();
    const created = items.map((item) => ({
      id: generateUuid(),
      recipientAccountId: item.recipientAccountId,
      recipientRole: item.recipientRole,
      type: item.type || 'info',
      title: String(item.title || '').trim(),
      message: String(item.message || '').trim(),
      data: item.data ? manager.cloneValue(item.data) : null,
      read: false,
      createdAt: nowIso,
    }));
    store.notifications.unshift(...created);
    if (store.notifications.length > MAX_STORED_NOTIFICATIONS) {
      store.notifications = store.notifications.slice(0, MAX_STORED_NOTIFICATIONS);
    }
    return created;
  }

  async function init() {
    return manager.withWriteLock(async () => {
      await manager.readRaw();
    });
  }

  async function getState({ syncActiveCodes = false } = {}) {
    if (!syncActiveCodes) {
      await manager.waitForIdle();
      return manager.cloneValue(await manager.readRaw());
    }

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const nowMs = nowFn();
      let mutated = false;
      for (const session of store.sessions) {
        if (advanceSessionIfExpired(session, nowMs)) {
          mutated = true;
        }
      }
      if (mutated) {
        await manager.writeAtomically(store);
      }
      return manager.cloneValue(store);
    });
  }

  async function createClass({ subjectName, topic, teacherAccountId, isDemo = false }) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const nowIso = new Date(nowFn()).toISOString();

      const record = {
        id: generateUuid(),
        subjectName: subjectName.trim(),
        topic: topic.trim(),
        teacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        ...(isDemo ? { isDemo: true } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      store.classes.push(record);
      await manager.writeAtomically(store);
      return manager.cloneValue(record);
    });
  }

  async function updateClass(classId, teacherAccountId, updater) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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

      const updated = await updater(manager.cloneValue(existing), store);
      updated.id = existing.id;
      updated.teacherAccountId = existing.teacherAccountId;
      updated.updatedAt = new Date(nowFn()).toISOString();
      store.classes[index] = updated;

      await manager.writeAtomically(store);
      return manager.cloneValue(updated);
    });
  }

  async function deleteClass(classId, teacherAccountId) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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
          'End active attendance sessions before deleting this class.',
          409,
          'ACTIVE_SESSION_EXISTS'
        );
      }

      const removedSessionIds = new Set(
        store.sessions.filter((s) => s.classId === classId).map((s) => s.id)
      );
      store.classes = store.classes.filter((item) => item.id !== classId);
      store.sessions = store.sessions.filter((s) => s.classId !== classId);
      store.records = store.records.filter(
        (r) => r.classId !== classId && !removedSessionIds.has(r.sessionId)
      );

      await manager.writeAtomically(store);
      return manager.cloneValue(targetClass);
    });
  }

  async function startSession({
    classId,
    teacherAccountId,
    rotationIntervalSeconds = DEFAULT_ROTATION_INTERVAL_SECONDS,
    activeStudentIds = [],
  }) {
    const interval = normalizeRotationInterval(rotationIntervalSeconds);

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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
          'Archived classes cannot start new attendance sessions.',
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

      const nowMs = nowFn();
      const nowIso = new Date(nowMs).toISOString();
      const expiresIso = new Date(nowMs + interval * 1000).toISOString();
      const currentCode = generateNumericOtp();

      const session = {
        id: generateUuid(),
        classId,
        teacherAccountId,
        status: SESSION_STATUS.ACTIVE,
        rotationIntervalSeconds: interval,
        currentCode,
        previousCode: null,
        codeRotatedAt: nowIso,
        codeExpiresAt: expiresIso,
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
          message: `${subjectLabel}${topicLabel ? ` (${topicLabel})` : ''} session is live with rotating code ${currentCode}.`,
          data: { classId, sessionId: session.id, ...demoFlag },
        },
      ];

      for (const studentId of activeStudentIds) {
        notifications.push({
          recipientAccountId: studentId,
          recipientRole: 'student',
          type: 'session_started',
          title: 'Attendance Open',
          message: `Attendance is open for ${subjectLabel}${topicLabel ? ` (${topicLabel})` : ''}. Submit the live code before the session closes.`,
          data: { classId, sessionId: session.id, ...demoFlag },
        });
      }

      appendNotificationsToStore(store, notifications);
      await manager.writeAtomically(store);
      return manager.cloneValue(session);
    });
  }

  async function rotateSessionCodeNow(sessionId, teacherAccountId) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const session = store.sessions.find((item) => item.id === sessionId);
      if (!session) {
        throw createStoreError('Attendance session not found.', 404, 'SESSION_NOT_FOUND');
      }
      if (session.teacherAccountId !== teacherAccountId) {
        throw createStoreError(
          'You do not have permission to manage this attendance session.',
          403,
          'FORBIDDEN'
        );
      }
      if (session.status !== SESSION_STATUS.ACTIVE) {
        throw createStoreError(
          'Ended attendance sessions cannot rotate codes.',
          400,
          'SESSION_ENDED'
        );
      }

      const nowMs = nowFn();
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

      await manager.writeAtomically(store);
      return manager.cloneValue(session);
    });
  }

  async function endSession(sessionId, teacherAccountId, activeStudentIds = []) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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
          'SESSION_ALREADY_ENDED'
        );
      }

      const targetClass = store.classes.find((item) => item.id === session.classId);
      const nowIso = new Date(nowFn()).toISOString();

      session.status = SESSION_STATUS.ENDED;
      session.endedAt = nowIso;
      session.updatedAt = nowIso;

      const existingStudentIds = new Set(
        store.records
          .filter((r) => r.sessionId === sessionId)
          .map((r) => r.studentAccountId)
      );

      for (const studentAccountId of activeStudentIds) {
        if (!existingStudentIds.has(studentAccountId)) {
          store.records.push({
            id: generateUuid(),
            sessionId,
            classId: session.classId,
            studentAccountId,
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
      const demoFlag = targetClass?.isDemo ? { isDemo: true } : {};

      appendNotificationsToStore(store, [
        {
          recipientAccountId: teacherAccountId,
          recipientRole: 'teacher',
          type: 'session_ended',
          title: 'Attendance Session Ended',
          message: `Session closed for ${subjectLabel}.`,
          data: { classId: session.classId, sessionId: session.id, ...demoFlag },
        },
      ]);

      await manager.writeAtomically(store);
      return manager.cloneValue(session);
    });
  }

  async function markStudentAttendance({
    sessionId,
    studentAccountId,
    code,
    studentIsDemo = false,
  }) {
    const submittedCode = normalizeAttendanceCode(code);
    if (!/^\d{6}$/.test(submittedCode)) {
      throw createStoreError(
        'Please enter the 6-digit attendance code.',
        400,
        'VALIDATION_ERROR'
      );
    }

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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
          'This class is outside your workspace.',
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

      const nowMs = nowFn();
      const expired = advanceSessionIfExpired(session, nowMs);
      if (expired) {
        await manager.writeAtomically(store);
        throw createStoreError(
          'That attendance code expired. Please enter the new live code.',
          400,
          'ATTENDANCE_CODE_EXPIRED'
        );
      }

      const existingRecord = store.records.find(
        (r) => r.sessionId === sessionId && r.studentAccountId === studentAccountId
      );
      if (existingRecord && existingRecord.status === ATTENDANCE_MARK_STATUS.PRESENT) {
        throw createStoreError(
          'Your attendance is already marked Present for this session.',
          409,
          'ALREADY_MARKED'
        );
      }

      if (submittedCode !== session.currentCode) {
        if (session.previousCode && submittedCode === session.previousCode) {
          throw createStoreError(
            'That attendance code has expired. Enter the latest code shown by your Teacher.',
            400,
            'ATTENDANCE_CODE_EXPIRED'
          );
        }
        throw createStoreError(
          'Invalid attendance code. Please check the live code with your Teacher.',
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
          id: generateUuid(),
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
      const demoFlag = targetClass.isDemo ? { isDemo: true } : {};

      appendNotificationsToStore(store, [
        {
          recipientAccountId: studentAccountId,
          recipientRole: 'student',
          type: 'attendance_marked',
          title: 'Attendance Confirmed',
          message: `Your attendance was marked Present for ${subjectLabel}.`,
          data: { classId: targetClass.id, sessionId: session.id, ...demoFlag },
        },
      ]);

      await manager.writeAtomically(store);
      return {
        record: manager.cloneValue(savedRecord),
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
    if (!Object.values(ATTENDANCE_MARK_STATUS).includes(normalizedStatus)) {
      throw createStoreError(
        'Attendance status must be present or absent.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 3) {
      throw createStoreError(
        'Please enter a brief correction reason (at least 3 characters).',
        400,
        'VALIDATION_ERROR'
      );
    }

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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

      if (!studentExists) {
        throw createStoreError('Student account not found.', 404, 'STUDENT_NOT_FOUND');
      }

      const nowIso = new Date(nowFn()).toISOString();
      const existingRecord = store.records.find(
        (r) => r.sessionId === sessionId && r.studentAccountId === studentAccountId
      );
      const previousStatus = existingRecord
        ? existingRecord.status
        : session.status === SESSION_STATUS.ENDED
          ? ATTENDANCE_MARK_STATUS.ABSENT
          : 'unmarked';

      let savedRecord;
      if (existingRecord) {
        existingRecord.previousStatus = existingRecord.status;
        existingRecord.status = normalizedStatus;
        existingRecord.markedAt =
          normalizedStatus === ATTENDANCE_MARK_STATUS.PRESENT
            ? existingRecord.markedAt || nowIso
            : null;
        existingRecord.correctedByAccountId = teacherAccountId;
        existingRecord.correctedByName = teacherName || 'Teacher';
        existingRecord.correctionNote = trimmedReason;
        existingRecord.correctedAt = nowIso;
        existingRecord.updatedAt = nowIso;
        savedRecord = existingRecord;
      } else {
        savedRecord = {
          id: generateUuid(),
          sessionId,
          classId: session.classId,
          studentAccountId,
          status: normalizedStatus,
          ...(targetClass.isDemo ? { isDemo: true } : {}),
          markedAt: normalizedStatus === ATTENDANCE_MARK_STATUS.PRESENT ? nowIso : null,
          markedByRole: 'teacher',
          previousStatus,
          correctedByAccountId: teacherAccountId,
          correctedByName: teacherName || 'Teacher',
          correctionNote: trimmedReason,
          correctedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.records.push(savedRecord);
      }

      const subjectLabel = getClassSubjectLabel(targetClass);
      const statusLabel =
        normalizedStatus === ATTENDANCE_MARK_STATUS.PRESENT ? 'Present' : 'Absent';
      const demoFlag = targetClass.isDemo ? { isDemo: true } : {};

      appendNotificationsToStore(store, [
        {
          recipientAccountId: studentAccountId,
          recipientRole: 'student',
          type: 'attendance_corrected',
          title: 'Attendance Record Updated',
          message: `Your attendance for ${subjectLabel} was updated to ${statusLabel} (${trimmedReason}).`,
          data: { classId: targetClass.id, sessionId: session.id, ...demoFlag },
        },
      ]);

      await manager.writeAtomically(store);
      return manager.cloneValue(savedRecord);
    });
  }

  async function markNotificationsRead(recipientAccountId, notificationIds = null) {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const targetIdSet = Array.isArray(notificationIds)
        ? new Set(notificationIds.filter(Boolean))
        : null;

      let updatedCount = 0;
      for (const item of store.notifications) {
        if (item.recipientAccountId !== recipientAccountId) {
          continue;
        }
        if (targetIdSet && !targetIdSet.has(item.id)) {
          continue;
        }
        if (!item.read) {
          item.read = true;
          updatedCount += 1;
        }
      }

      if (updatedCount > 0) {
        await manager.writeAtomically(store);
      }

      return { updatedCount };
    });
  }

  async function clearDemoData() {
    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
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

      await manager.writeAtomically(store);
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

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();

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

      const now = nowFn();
      const isoTwoDaysAgo = new Date(now - 48 * 3600 * 1000).toISOString();
      const isoYesterday = new Date(now - 24 * 3600 * 1000).toISOString();
      const isoNow = new Date(now).toISOString();

      const dsaClass = {
        id: generateUuid(),
        subjectName: 'Data Structures & Algorithms',
        topic: 'Trees & Graph Traversal',
        teacherAccountId: demoTeacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        isDemo: true,
        createdAt: isoTwoDaysAgo,
        updatedAt: isoTwoDaysAgo,
      };
      const osClass = {
        id: generateUuid(),
        subjectName: 'Operating Systems',
        topic: 'CPU Scheduling & Deadlocks',
        teacherAccountId: demoTeacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        isDemo: true,
        createdAt: isoYesterday,
        updatedAt: isoYesterday,
      };
      const cnClass = {
        id: generateUuid(),
        subjectName: 'Computer Networks',
        topic: 'TCP Congestion Control',
        teacherAccountId: demoTeacherAccountId,
        status: CLASS_STATUS.ACTIVE,
        isDemo: true,
        createdAt: isoNow,
        updatedAt: isoNow,
      };

      const dsaSession = {
        id: generateUuid(),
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
        id: generateUuid(),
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
            id: generateUuid(),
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
            id: generateUuid(),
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

      await manager.writeAtomically(store);
      return {
        createdClasses: 3,
        createdSessions: 2,
        createdRecords,
        skipped: false,
      };
    });
  }

  return {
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
