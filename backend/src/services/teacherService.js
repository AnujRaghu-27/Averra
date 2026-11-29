const { AppError } = require('../middleware/errorHandler');
const { ACCOUNT_STATUS, ROLES, sanitizeAccount } = require('../models/accountModel');
const { accountStore } = require('../storage/accountStore');
const {
  CLASS_STATUS,
  SESSION_STATUS,
  attendanceStore,
  getClassSubjectLabel,
  getClassTopicLabel,
} = require('../storage/attendanceStore');
const {
  buildClassAttendanceReportCsv,
  buildStudentLookup,
  calculateAttendancePercentage,
  computeSessionRemainingSeconds,
  computeStudentMetricsForSessions,
  getInstitutionStudentIds,
  mapStoreErrorToAppError,
  summarizeSessionRoster,
} = require('./attendanceMetrics');

function formatSessionSummary(session, classItem, records, studentMap) {
  const rosterSummary = summarizeSessionRoster(session, records, studentMap);
  return {
    id: session.id,
    classId: session.classId,
    subjectName: getClassSubjectLabel(classItem),
    topic: getClassTopicLabel(classItem),
    status: session.status,
    rotationIntervalSeconds: session.rotationIntervalSeconds,
    currentCode: session.status === SESSION_STATUS.ACTIVE ? session.currentCode : null,
    codeRotatedAt: session.codeRotatedAt,
    codeExpiresAt: session.codeExpiresAt,
    remainingSeconds: computeSessionRemainingSeconds(session),
    rotationCount: session.rotationCount || 0,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    presentCount: rosterSummary.presentCount,
    absentCount: rosterSummary.absentCount,
    pendingCount: rosterSummary.pendingCount,
    totalStudents: rosterSummary.totalStudents,
    attendancePercentage: rosterSummary.attendancePercentage,
  };
}

function createTeacherService({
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

  async function loadTeacherContext(teacherUser, { syncActiveCodes = true } = {}) {
    const isDemoTeacher = Boolean(teacherUser.isDemo);
    const [allAccounts, state] = await Promise.all([
      accounts.getAllAccounts(),
      attendance.getState({ syncActiveCodes }),
    ]);

    const scopedStudents = allAccounts.students.filter(
      (s) => Boolean(s.isDemo) === isDemoTeacher
    );
    const studentMap = buildStudentLookup(scopedStudents);
    const activeStudentsCount = scopedStudents.filter(
      (s) => s.status === ACCOUNT_STATUS.ACTIVE
    ).length;

    const teacherClasses = state.classes
      .filter(
        (item) =>
          item.teacherAccountId === teacherUser.id &&
          Boolean(item.isDemo) === isDemoTeacher
      )
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

    return { state, studentMap, activeStudentsCount, teacherClasses, isDemoTeacher };
  }

  function buildClassOverviewCard(classItem, state, studentMap, activeStudentsCount) {
    const subjectName = getClassSubjectLabel(classItem);
    const topic = getClassTopicLabel(classItem);
    const classSessions = state.sessions
      .filter((s) => s.classId === classItem.id)
      .sort((a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || ''));

    const activeSession =
      classSessions.find((s) => s.status === SESSION_STATUS.ACTIVE) || null;
    const endedSessions = classSessions.filter((s) => s.status === SESSION_STATUS.ENDED);

    const participantIds = getInstitutionStudentIds(
      studentMap,
      state.records
        .filter((r) => r.classId === classItem.id)
        .map((r) => r.studentAccountId)
    );

    let presentSlots = 0;
    let totalSlots = 0;
    for (const studentId of participantIds) {
      const m = computeStudentMetricsForSessions(studentId, classSessions, state.records);
      presentSlots += m.attended;
      totalSlots += m.total;
    }

    return {
      id: classItem.id,
      subjectName,
      topic,
      status: classItem.status,
      studentsCount: activeStudentsCount,
      sessionsCount: classSessions.length,
      endedSessionsCount: endedSessions.length,
      attendancePercentage: calculateAttendancePercentage(presentSlots, totalSlots),
      activeSession: activeSession
        ? formatSessionSummary(activeSession, classItem, state.records, studentMap)
        : null,
      createdAt: classItem.createdAt,
      updatedAt: classItem.updatedAt,
    };
  }

  async function getDashboardSummary(teacherUser) {
    const { state, studentMap, activeStudentsCount, teacherClasses } =
      await loadTeacherContext(teacherUser);
    const activeClasses = teacherClasses.filter((c) => c.status === CLASS_STATUS.ACTIVE);
    const archivedClasses = teacherClasses.filter((c) => c.status === CLASS_STATUS.ARCHIVED);

    const classById = new Map(teacherClasses.map((c) => [c.id, c]));
    const teacherSessions = state.sessions
      .filter((s) => classById.has(s.classId))
      .sort((a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || ''));

    const activeSessions = teacherSessions
      .filter((s) => s.status === SESSION_STATUS.ACTIVE)
      .map((s) =>
        formatSessionSummary(s, classById.get(s.classId), state.records, studentMap)
      );

    const teacherNotifications = state.notifications
      .filter((n) => n.recipientAccountId === teacherUser.id)
      .slice(0, 20);
    const unreadNotificationsCount = state.notifications.filter(
      (n) => n.recipientAccountId === teacherUser.id && !n.read
    ).length;

    const recentActivity = teacherSessions.slice(0, 5).map((s) => {
      const cls = classById.get(s.classId);
      const summary = formatSessionSummary(s, cls, state.records, studentMap);
      return {
        id: s.id,
        type: s.status === SESSION_STATUS.ACTIVE ? 'session_active' : 'session_ended',
        classId: s.classId,
        subjectName: getClassSubjectLabel(cls),
        topic: getClassTopicLabel(cls),
        status: s.status,
        presentCount: summary.presentCount,
        absentCount: summary.absentCount,
        totalStudents: summary.totalStudents,
        timestamp: s.endedAt || s.startedAt,
      };
    });

    return {
      teacher: sanitizeAccount(teacherUser),
      message: 'Teacher dashboard access verified.',
      summary: {
        totalClasses: teacherClasses.length,
        activeClasses: activeClasses.length,
        archivedClasses: archivedClasses.length,
        totalEnrolledStudents: activeClasses.length > 0 ? activeStudentsCount : 0,
        activeSessionsCount: activeSessions.length,
        totalSessionsCount: teacherSessions.length,
      },
      activeSessions,
      classes: teacherClasses.map((cls) =>
        buildClassOverviewCard(cls, state, studentMap, activeStudentsCount)
      ),
      recentActivity,
      notifications: teacherNotifications,
      unreadNotificationsCount,
    };
  }

  async function listClasses(teacherUser, { status = 'all', search = '' } = {}) {
    const normalizedStatus = String(status || 'all').toLowerCase();
    if (!['all', CLASS_STATUS.ACTIVE, CLASS_STATUS.ARCHIVED].includes(normalizedStatus)) {
      throw new AppError(
        'Class status filter must be all, active, or archived.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const { state, studentMap, activeStudentsCount, teacherClasses } =
      await loadTeacherContext(teacherUser);
    const query = String(search || '').trim().toLowerCase();

    const filtered = teacherClasses.filter((cls) => {
      if (normalizedStatus !== 'all' && cls.status !== normalizedStatus) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        getClassSubjectLabel(cls).toLowerCase().includes(query) ||
        getClassTopicLabel(cls).toLowerCase().includes(query)
      );
    });

    return {
      classes: filtered.map((cls) =>
        buildClassOverviewCard(cls, state, studentMap, activeStudentsCount)
      ),
      counts: {
        total: teacherClasses.length,
        active: teacherClasses.filter((c) => c.status === CLASS_STATUS.ACTIVE).length,
        archived: teacherClasses.filter((c) => c.status === CLASS_STATUS.ARCHIVED).length,
      },
    };
  }

  async function createClass(teacherUser, payload = {}) {
    const rawSubject = payload.subjectName ?? payload.name ?? '';
    const rawTopic = payload.topic ?? payload.subject ?? '';
    const trimmedSubject = typeof rawSubject === 'string' ? rawSubject.trim() : '';
    const trimmedTopic = typeof rawTopic === 'string' ? rawTopic.trim() : '';

    if (!trimmedSubject || trimmedSubject.length < 2) {
      throw new AppError(
        'Subject name must be at least 2 characters.',
        400,
        'VALIDATION_ERROR'
      );
    }
    if (trimmedSubject.length > 80) {
      throw new AppError(
        'Subject name cannot exceed 80 characters.',
        400,
        'VALIDATION_ERROR'
      );
    }
    if (!trimmedTopic || trimmedTopic.length < 2) {
      throw new AppError(
        'Topic being taught must be at least 2 characters.',
        400,
        'VALIDATION_ERROR'
      );
    }
    if (trimmedTopic.length > 200) {
      throw new AppError('Topic cannot exceed 200 characters.', 400, 'VALIDATION_ERROR');
    }

    const created = await wrapStoreCall(() =>
      attendance.createClass({
        subjectName: trimmedSubject,
        topic: trimmedTopic,
        teacherAccountId: teacherUser.id,
        isDemo: Boolean(teacherUser.isDemo),
      })
    );

    const { state, studentMap, activeStudentsCount } = await loadTeacherContext(
      teacherUser,
      { syncActiveCodes: false }
    );
    return {
      class: buildClassOverviewCard(created, state, studentMap, activeStudentsCount),
    };
  }

  async function getClassDetails(teacherUser, classId) {
    const { state, studentMap, activeStudentsCount } =
      await loadTeacherContext(teacherUser);
    const targetClass = state.classes.find((c) => c.id === classId);
    if (!targetClass) {
      throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');
    }
    if (targetClass.teacherAccountId !== teacherUser.id) {
      throw new AppError(
        'You do not have permission to view this class.',
        403,
        'FORBIDDEN'
      );
    }

    const classSessions = state.sessions
      .filter((s) => s.classId === classId)
      .sort((a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || ''));

    const participantIds = getInstitutionStudentIds(
      studentMap,
      state.records
        .filter((r) => r.classId === classId)
        .map((r) => r.studentAccountId)
    );

    const students = Array.from(participantIds)
      .map((studentId) => studentMap.get(studentId))
      .filter(Boolean)
      .map((student) => {
        const metrics = computeStudentMetricsForSessions(
          student.id,
          classSessions,
          state.records
        );
        return {
          ...student,
          attended: metrics.attended,
          absent: metrics.absent,
          totalSessions: metrics.total,
          attendancePercentage: metrics.percentage,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const formattedSessions = classSessions.map((s) =>
      formatSessionSummary(s, targetClass, state.records, studentMap)
    );

    return {
      class: buildClassOverviewCard(
        targetClass,
        state,
        studentMap,
        activeStudentsCount
      ),
      students,
      activeSession:
        formattedSessions.find((s) => s.status === SESSION_STATUS.ACTIVE) || null,
      sessions: formattedSessions,
    };
  }

  async function updateClass(teacherUser, classId, payload = {}) {
    const incomingSubject =
      payload.subjectName !== undefined ? payload.subjectName : payload.name;
    const incomingTopic =
      payload.topic !== undefined ? payload.topic : payload.subject;
    const { status } = payload;

    const updated = await wrapStoreCall(() =>
      attendance.updateClass(classId, teacherUser.id, (existing, store) => {
        const next = {
          ...existing,
          subjectName: getClassSubjectLabel(existing),
          topic: getClassTopicLabel(existing),
        };

        if (incomingSubject !== undefined) {
          const trimmed = String(incomingSubject || '').trim();
          if (!trimmed || trimmed.length < 2) {
            throw new AppError(
              'Subject name must be at least 2 characters.',
              400,
              'VALIDATION_ERROR'
            );
          }
          next.subjectName = trimmed;
        }

        if (incomingTopic !== undefined) {
          const trimmedTopic = String(incomingTopic || '').trim();
          if (!trimmedTopic || trimmedTopic.length < 2) {
            throw new AppError(
              'Topic being taught must be at least 2 characters.',
              400,
              'VALIDATION_ERROR'
            );
          }
          next.topic = trimmedTopic;
        }

        if (status !== undefined) {
          const normalizedStatus = String(status || '').trim().toLowerCase();
          if (![CLASS_STATUS.ACTIVE, CLASS_STATUS.ARCHIVED].includes(normalizedStatus)) {
            throw new AppError(
              'Class status must be active or archived.',
              400,
              'VALIDATION_ERROR'
            );
          }
          if (normalizedStatus === CLASS_STATUS.ARCHIVED) {
            const hasLive = store.sessions.some(
              (s) => s.classId === classId && s.status === SESSION_STATUS.ACTIVE
            );
            if (hasLive) {
              throw new AppError(
                'End active attendance sessions before archiving this class.',
                409,
                'ACTIVE_SESSION_EXISTS'
              );
            }
          }
          next.status = normalizedStatus;
        }

        return next;
      })
    );

    const { state, studentMap, activeStudentsCount } = await loadTeacherContext(
      teacherUser,
      { syncActiveCodes: false }
    );
    return {
      class: buildClassOverviewCard(updated, state, studentMap, activeStudentsCount),
    };
  }

  async function deleteClass(teacherUser, classId) {
    return wrapStoreCall(() => attendance.deleteClass(classId, teacherUser.id));
  }

  async function startAttendanceSession(teacherUser, classId, { rotationIntervalSeconds } = {}) {
    const isDemoTeacher = Boolean(teacherUser.isDemo);
    const allStudents = await accounts.getAccountsByRole(ROLES.STUDENT);
    const activeStudentIds = allStudents
      .filter(
        (s) =>
          s.status === ACCOUNT_STATUS.ACTIVE && Boolean(s.isDemo) === isDemoTeacher
      )
      .map((s) => s.id);

    const session = await wrapStoreCall(() =>
      attendance.startSession({
        classId,
        teacherAccountId: teacherUser.id,
        rotationIntervalSeconds,
        activeStudentIds,
      })
    );

    return getSessionDetails(teacherUser, session.id);
  }

  async function getSessionDetails(teacherUser, sessionId) {
    const { state, studentMap, activeStudentsCount } = await loadTeacherContext(
      teacherUser,
      { syncActiveCodes: true }
    );
    const session = state.sessions.find((s) => s.id === sessionId);
    if (!session) {
      throw new AppError('Attendance session not found.', 404, 'SESSION_NOT_FOUND');
    }

    const targetClass = state.classes.find((c) => c.id === session.classId);
    if (!targetClass || targetClass.teacherAccountId !== teacherUser.id) {
      throw new AppError(
        'You do not have permission to view this attendance session.',
        403,
        'FORBIDDEN'
      );
    }

    const rosterSummary = summarizeSessionRoster(session, state.records, studentMap);

    return {
      session: formatSessionSummary(session, targetClass, state.records, studentMap),
      class: buildClassOverviewCard(
        targetClass,
        state,
        studentMap,
        activeStudentsCount
      ),
      roster: rosterSummary.entries,
      presentStudents: rosterSummary.entries.filter((e) => e.status === 'present'),
      absentStudents: rosterSummary.entries.filter((e) => e.status === 'absent'),
      pendingStudents: rosterSummary.entries.filter((e) => e.status === 'pending'),
    };
  }

  async function rotateSessionCode(teacherUser, sessionId) {
    await wrapStoreCall(() => attendance.rotateSessionCodeNow(sessionId, teacherUser.id));
    return getSessionDetails(teacherUser, sessionId);
  }

  async function endAttendanceSession(teacherUser, sessionId) {
    const isDemoTeacher = Boolean(teacherUser.isDemo);
    const allStudents = await accounts.getAccountsByRole(ROLES.STUDENT);
    const activeStudentIds = allStudents
      .filter(
        (s) =>
          s.status === ACCOUNT_STATUS.ACTIVE && Boolean(s.isDemo) === isDemoTeacher
      )
      .map((s) => s.id);

    await wrapStoreCall(() =>
      attendance.endSession(sessionId, teacherUser.id, activeStudentIds)
    );
    return getSessionDetails(teacherUser, sessionId);
  }

  async function correctAttendanceRecord(
    teacherUser,
    sessionId,
    studentAccountId,
    { status, reason }
  ) {
    const isDemoTeacher = Boolean(teacherUser.isDemo);
    const targetStudent = await accounts.findById(studentAccountId);
    const studentExists = Boolean(
      targetStudent &&
        targetStudent.role === ROLES.STUDENT &&
        Boolean(targetStudent.isDemo) === isDemoTeacher
    );

    const updatedRecord = await wrapStoreCall(() =>
      attendance.correctAttendanceRecord({
        sessionId,
        studentAccountId,
        status,
        teacherAccountId: teacherUser.id,
        teacherName: teacherUser.name,
        reason,
        studentExists,
      })
    );

    const details = await getSessionDetails(teacherUser, sessionId);
    return {
      ...details,
      correctedRecord: updatedRecord,
    };
  }

  async function getClassAttendanceReport(teacherUser, classId, { format = 'json' } = {}) {
    const { state, studentMap, activeStudentsCount } = await loadTeacherContext(
      teacherUser,
      { syncActiveCodes: true }
    );
    const targetClass = state.classes.find((c) => c.id === classId);
    if (!targetClass) {
      throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');
    }
    if (targetClass.teacherAccountId !== teacherUser.id) {
      throw new AppError(
        'You do not have permission to view reports for this class.',
        403,
        'FORBIDDEN'
      );
    }

    const classSessions = state.sessions
      .filter((s) => s.classId === classId)
      .sort((a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || ''));

    const endedSessions = classSessions.filter((s) => s.status === SESSION_STATUS.ENDED);
    const participantIds = getInstitutionStudentIds(
      studentMap,
      state.records
        .filter((r) => r.classId === classId)
        .map((r) => r.studentAccountId)
    );

    const studentReports = Array.from(participantIds)
      .map((studentId) => {
        const account = studentMap.get(studentId);
        if (!account) {
          return null;
        }
        const metrics = computeStudentMetricsForSessions(
          studentId,
          classSessions,
          state.records
        );
        return {
          studentAccountId: studentId,
          studentId: account.studentId || 'UNKNOWN',
          name: account.name || 'Student',
          email: account.email || '',
          attended: metrics.attended,
          absent: metrics.absent,
          total: metrics.total,
          percentage: metrics.percentage,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));

    const totalPresent = studentReports.reduce((sum, item) => sum + item.attended, 0);
    const totalSlots = studentReports.reduce((sum, item) => sum + item.total, 0);

    if (String(format).toLowerCase() === 'csv') {
      const safeName = getClassSubjectLabel(targetClass)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      return {
        csv: buildClassAttendanceReportCsv({
          classItem: targetClass,
          sessions: classSessions,
          studentReports,
        }),
        fileName: `averra-${safeName || 'class'}-attendance-report.csv`,
      };
    }

    return {
      class: buildClassOverviewCard(
        targetClass,
        state,
        studentMap,
        activeStudentsCount
      ),
      summary: {
        totalSessions: classSessions.length,
        endedSessions: endedSessions.length,
        totalStudents: studentReports.length,
        totalPresentRecords: totalPresent,
        totalRecords: totalSlots,
        overallPercentage: calculateAttendancePercentage(totalPresent, totalSlots),
      },
      sessions: classSessions.map((s) =>
        formatSessionSummary(s, targetClass, state.records, studentMap)
      ),
      studentReports,
    };
  }

  async function getNotifications(teacherUser) {
    const state = await attendance.getState({ syncActiveCodes: false });
    const notifications = state.notifications.filter(
      (n) => n.recipientAccountId === teacherUser.id
    );
    return {
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
    };
  }

  async function markNotificationsRead(teacherUser, notificationIds = null) {
    return attendance.markNotificationsRead(teacherUser.id, notificationIds);
  }

  return {
    getDashboardSummary,
    listClasses,
    createClass,
    getClassDetails,
    updateClass,
    deleteClass,
    startAttendanceSession,
    getSessionDetails,
    rotateSessionCode,
    endAttendanceSession,
    correctAttendanceRecord,
    getClassAttendanceReport,
    getNotifications,
    markNotificationsRead,
  };
}

const teacherService = createTeacherService();

module.exports = {
  createTeacherService,
  teacherService,
};
