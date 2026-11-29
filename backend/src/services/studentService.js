const { AppError } = require('../middleware/errorHandler');
const { sanitizeAccount } = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const {
  ATTENDANCE_MARK_STATUS,
  CLASS_STATUS,
  SESSION_STATUS,
  attendanceStore,
  getClassSubjectLabel,
  getClassTopicLabel,
} = require('../storage/attendanceStore');
const {
  computeSessionRemainingSeconds,
  computeStudentMetricsForSessions,
  mapStoreErrorToAppError,
} = require('./attendanceMetrics');

function buildTeacherMap(teachers = []) {
  const map = new Map();
  for (const teacher of teachers) {
    map.set(teacher.id, sanitizeAccount(teacher));
  }
  return map;
}

function createStudentService({
  accounts = accountStore,
  attendance = attendanceStore,
} = {}) {
  async function wrapStoreCall(fn) {
    try {
      return await fn();
    } catch (error) {
      throw mapStoreErrorToAppError(error, AppError);
    }
  }

  async function loadStudentContext({ syncActiveCodes = true } = {}) {
    const [allAccounts, state] = await Promise.all([
      accounts.getAllAccounts(),
      attendance.getState({ syncActiveCodes }),
    ]);

    const teacherMap = buildTeacherMap(allAccounts.teachers);
    return { state, teacherMap };
  }

  function getInstitutionClassesForStudent(studentUser, state) {
    const isDemoStudent = Boolean(studentUser.isDemo);
    const recordedClassIds = new Set(
      state.records
        .filter((r) => r.studentAccountId === studentUser.id)
        .map((r) => r.classId)
    );

    return state.classes
      .filter(
        (cls) =>
          Boolean(cls.isDemo) === isDemoStudent &&
          (cls.status === CLASS_STATUS.ACTIVE || recordedClassIds.has(cls.id))
      )
      .sort((a, b) =>
        getClassSubjectLabel(a).localeCompare(getClassSubjectLabel(b))
      );
  }

  function computeStudentClassMetrics(studentAccountId, classItem, state) {
    const classSessions = state.sessions.filter((s) => s.classId === classItem.id);
    return computeStudentMetricsForSessions(
      studentAccountId,
      classSessions,
      state.records
    );
  }

  function formatClassCard(studentAccountId, classItem, state, teacherMap) {
    const teacher = teacherMap.get(classItem.teacherAccountId) || null;
    const metrics = computeStudentClassMetrics(studentAccountId, classItem, state);
    const subjectName = getClassSubjectLabel(classItem);
    const topic = getClassTopicLabel(classItem);

    const activeSession =
      state.sessions.find(
        (s) => s.classId === classItem.id && s.status === SESSION_STATUS.ACTIVE
      ) || null;

    const activeMarkRecord = activeSession
      ? state.records.find(
          (r) =>
            r.sessionId === activeSession.id &&
            r.studentAccountId === studentAccountId
        ) || null
      : null;

    return {
      id: classItem.id,
      subjectName,
      topic,
      status: classItem.status,
      teacherName: teacher?.name || 'Instructor',
      teacherEmail: teacher?.email || '',
      attendance: metrics,
      hasActiveSession: Boolean(activeSession),
      activeSession: activeSession
        ? {
            id: activeSession.id,
            classId: classItem.id,
            subjectName,
            topic,
            teacherName: teacher?.name || 'Instructor',
            startedAt: activeSession.startedAt,
            codeExpiresAt: activeSession.codeExpiresAt,
            remainingSeconds: computeSessionRemainingSeconds(activeSession),
            alreadyMarked:
              activeMarkRecord?.status === ATTENDANCE_MARK_STATUS.PRESENT,
            markedAt: activeMarkRecord?.markedAt || null,
          }
        : null,
      createdAt: classItem.createdAt,
    };
  }

  function buildStudentAttendanceHistory(
    studentAccountId,
    state,
    teacherMap,
    visibleClasses,
    classFilterId = null
  ) {
    const visibleClassMap = new Map(visibleClasses.map((c) => [c.id, c]));
    const targetSessions = state.sessions.filter((sess) => {
      if (!visibleClassMap.has(sess.classId)) {
        return false;
      }
      if (classFilterId && sess.classId !== classFilterId) {
        return false;
      }
      return true;
    });

    const recordBySessionId = new Map(
      state.records
        .filter((r) => r.studentAccountId === studentAccountId)
        .map((r) => [r.sessionId, r])
    );

    return targetSessions
      .map((sess) => {
        const cls = visibleClassMap.get(sess.classId);
        const record = recordBySessionId.get(sess.id) || null;
        const teacher = cls ? teacherMap.get(cls.teacherAccountId) : null;
        const status =
          record?.status === ATTENDANCE_MARK_STATUS.PRESENT
            ? ATTENDANCE_MARK_STATUS.PRESENT
            : ATTENDANCE_MARK_STATUS.ABSENT;

        return {
          id: record?.id || `session-${sess.id}`,
          sessionId: sess.id,
          classId: sess.classId,
          subjectName: getClassSubjectLabel(cls),
          topic: getClassTopicLabel(cls),
          teacherName: teacher?.name || 'Instructor',
          status,
          sessionStatus: sess.status,
          markedAt: status === ATTENDANCE_MARK_STATUS.PRESENT ? record?.markedAt || null : null,
          sessionStartedAt: sess.startedAt,
          sessionEndedAt: sess.endedAt || null,
          correctedByName: record?.correctedByName || null,
          correctionNote: record?.correctionNote || null,
          correctedAt: record?.correctedAt || null,
        };
      })
      .sort(
        (a, b) =>
          Date.parse(b.markedAt || b.sessionStartedAt || '') -
          Date.parse(a.markedAt || a.sessionStartedAt || '')
      );
  }

  async function getDashboard(studentUser) {
    const { state, teacherMap } = await loadStudentContext();
    const visibleClasses = getInstitutionClassesForStudent(studentUser, state);
    const activeClasses = visibleClasses.filter((c) => c.status === CLASS_STATUS.ACTIVE);

    const classCards = activeClasses.map((cls) =>
      formatClassCard(studentUser.id, cls, state, teacherMap)
    );
    const activeSessions = classCards
      .filter((c) => c.activeSession)
      .map((c) => c.activeSession);

    const history = buildStudentAttendanceHistory(
      studentUser.id,
      state,
      teacherMap,
      visibleClasses
    );
    const attended = history.filter(
      (h) => h.status === ATTENDANCE_MARK_STATUS.PRESENT
    ).length;
    const total = history.length;
    const absent = Math.max(0, total - attended);

    const studentNotifications = state.notifications
      .filter((n) => n.recipientAccountId === studentUser.id)
      .slice(0, 20);
    const unreadNotificationsCount = state.notifications.filter(
      (n) => n.recipientAccountId === studentUser.id && !n.read
    ).length;

    return {
      student: sanitizeAccount(studentUser),
      message: 'Student dashboard access verified.',
      attendanceSummary: {
        attended,
        absent,
        total,
        percentage:
          total > 0 ? Math.round((attended / total) * 1000) / 10 : null,
      },
      classes: classCards,
      activeSessions,
      recentAttendance: history.slice(0, 8),
      notifications: studentNotifications,
      unreadNotificationsCount,
    };
  }

  async function listAvailableClasses(studentUser) {
    const { state, teacherMap } = await loadStudentContext();
    const visibleClasses = getInstitutionClassesForStudent(studentUser, state);

    return {
      classes: visibleClasses.map((cls) =>
        formatClassCard(studentUser.id, cls, state, teacherMap)
      ),
    };
  }

  async function getClassDetails(studentUser, classId) {
    const { state, teacherMap } = await loadStudentContext();
    const targetClass = state.classes.find((c) => c.id === classId);
    if (!targetClass) {
      throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');
    }

    const visibleClasses = getInstitutionClassesForStudent(studentUser, state);
    if (!visibleClasses.some((c) => c.id === classId)) {
      throw new AppError('Class is no longer available.', 404, 'CLASS_NOT_FOUND');
    }

    const card = formatClassCard(studentUser.id, targetClass, state, teacherMap);
    const attendanceHistory = buildStudentAttendanceHistory(
      studentUser.id,
      state,
      teacherMap,
      [targetClass],
      classId
    );

    return {
      class: card,
      activeSession: card.activeSession,
      attendanceHistory,
    };
  }

  async function getActiveSessions(studentUser) {
    const isDemoStudent = Boolean(studentUser.isDemo);
    const { state, teacherMap } = await loadStudentContext({ syncActiveCodes: true });
    const activeClasses = state.classes.filter(
      (cls) =>
        cls.status === CLASS_STATUS.ACTIVE && Boolean(cls.isDemo) === isDemoStudent
    );

    const sessions = activeClasses
      .map((cls) => formatClassCard(studentUser.id, cls, state, teacherMap))
      .filter((card) => Boolean(card.activeSession))
      .map((card) => card.activeSession);

    return { sessions };
  }

  async function markAttendance(studentUser, sessionId, { code }) {
    const result = await wrapStoreCall(() =>
      attendance.markStudentAttendance({
        sessionId,
        studentAccountId: studentUser.id,
        code,
        studentIsDemo: Boolean(studentUser.isDemo),
      })
    );

    return {
      message: `Attendance marked Present for ${result.subjectName}.`,
      record: result.record,
      subjectName: result.subjectName,
      topic: result.topic,
    };
  }

  async function getAttendanceHistory(studentUser, { classId = '', status = 'all' } = {}) {
    const normalizedStatus = String(status || 'all').toLowerCase();
    if (
      !['all', ATTENDANCE_MARK_STATUS.PRESENT, ATTENDANCE_MARK_STATUS.ABSENT].includes(
        normalizedStatus
      )
    ) {
      throw new AppError(
        'Attendance filter must be all, present, or absent.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const { state, teacherMap } = await loadStudentContext({ syncActiveCodes: false });
    const visibleClasses = getInstitutionClassesForStudent(studentUser, state);

    if (classId && !visibleClasses.some((c) => c.id === classId)) {
      throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');
    }

    const allSessionsHistory = buildStudentAttendanceHistory(
      studentUser.id,
      state,
      teacherMap,
      visibleClasses
    );

    const overallAttended = allSessionsHistory.filter(
      (h) => h.status === ATTENDANCE_MARK_STATUS.PRESENT
    ).length;
    const overallTotal = allSessionsHistory.length;
    const overallAbsent = Math.max(0, overallTotal - overallAttended);

    const scopedRecords = classId
      ? allSessionsHistory.filter((r) => r.classId === classId)
      : allSessionsHistory;

    const filteredRecords =
      normalizedStatus === 'all'
        ? scopedRecords
        : scopedRecords.filter((h) => h.status === normalizedStatus);

    const classBreakdown = visibleClasses.map((cls) => {
      const metrics = computeStudentClassMetrics(studentUser.id, cls, state);
      const teacher = teacherMap.get(cls.teacherAccountId);
      return {
        classId: cls.id,
        subjectName: getClassSubjectLabel(cls),
        topic: getClassTopicLabel(cls),
        teacherName: teacher?.name || 'Instructor',
        ...metrics,
      };
    });

    return {
      overall: {
        attended: overallAttended,
        absent: overallAbsent,
        total: overallTotal,
        percentage:
          overallTotal > 0
            ? Math.round((overallAttended / overallTotal) * 1000) / 10
            : null,
      },
      classBreakdown,
      records: filteredRecords,
    };
  }

  async function getNotifications(studentUser) {
    const state = await attendance.getState({ syncActiveCodes: false });
    const notifications = state.notifications.filter(
      (n) => n.recipientAccountId === studentUser.id
    );
    return {
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
    };
  }

  async function markNotificationsRead(studentUser, notificationIds = null) {
    return attendance.markNotificationsRead(studentUser.id, notificationIds);
  }

  return {
    getDashboard,
    listAvailableClasses,
    getClassDetails,
    getActiveSessions,
    markAttendance,
    getAttendanceHistory,
    getNotifications,
    markNotificationsRead,
  };
}

const studentService = createStudentService();

module.exports = {
  createStudentService,
  studentService,
};
