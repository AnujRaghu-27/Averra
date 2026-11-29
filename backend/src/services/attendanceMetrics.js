const { ACCOUNT_STATUS, sanitizeAccount } = require('../models/accountModel');
const {
  ATTENDANCE_MARK_STATUS,
  SESSION_STATUS,
  getClassSubjectLabel,
  getClassTopicLabel,
} = require('../storage/attendanceStore');

function calculateAttendancePercentage(attended, total) {
  if (!total || total <= 0) {
    return null;
  }
  return Math.round((attended / total) * 1000) / 10;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function mapStoreErrorToAppError(error, AppErrorClass) {
  if (error instanceof AppErrorClass) {
    return error;
  }
  if (error?.statusCode && error?.code) {
    return new AppErrorClass(error.message, error.statusCode, error.code);
  }
  return error;
}

function buildStudentLookup(studentAccounts = []) {
  const map = new Map();
  for (const account of studentAccounts) {
    map.set(account.id, sanitizeAccount(account));
  }
  return map;
}

function getInstitutionStudentIds(studentMap, extraIds = []) {
  const ids = new Set();
  for (const [id, account] of studentMap.entries()) {
    if (account.status === ACCOUNT_STATUS.ACTIVE) {
      ids.add(id);
    }
  }
  for (const extraId of extraIds) {
    if (extraId) {
      ids.add(extraId);
    }
  }
  return ids;
}

function computeSessionRemainingSeconds(session, nowMs = Date.now()) {
  if (!session || session.status !== SESSION_STATUS.ACTIVE) {
    return 0;
  }
  const expiresMs = Date.parse(session.codeExpiresAt || '');
  if (!Number.isFinite(expiresMs)) {
    return 0;
  }
  return Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));
}

function summarizeSessionRoster(session, records, studentMap) {
  const sessionRecords = records.filter((r) => r.sessionId === session.id);
  const recordByStudentId = new Map(sessionRecords.map((r) => [r.studentAccountId, r]));

  const candidateStudentIds = getInstitutionStudentIds(
    studentMap,
    sessionRecords.map((r) => r.studentAccountId)
  );

  const entries = [];
  for (const studentId of candidateStudentIds) {
    const account = studentMap.get(studentId);
    const existingRecord = recordByStudentId.get(studentId) || null;
    if (!existingRecord && account?.status !== ACCOUNT_STATUS.ACTIVE) {
      continue;
    }

    const status = existingRecord
      ? existingRecord.status
      : session.status === SESSION_STATUS.ENDED
        ? ATTENDANCE_MARK_STATUS.ABSENT
        : 'pending';

    entries.push({
      studentAccountId: studentId,
      studentId: account?.studentId || 'UNKNOWN',
      name: account?.name || 'Former Student',
      email: account?.email || '',
      accountStatus: account?.status || 'unknown',
      status,
      markedAt: existingRecord?.markedAt || null,
      markedByRole: existingRecord?.markedByRole || null,
      previousStatus: existingRecord?.previousStatus || null,
      correctedByName: existingRecord?.correctedByName || null,
      correctionNote: existingRecord?.correctionNote || null,
      correctedAt: existingRecord?.correctedAt || null,
    });
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));

  const presentCount = entries.filter(
    (e) => e.status === ATTENDANCE_MARK_STATUS.PRESENT
  ).length;
  const absentCount = entries.filter(
    (e) => e.status === ATTENDANCE_MARK_STATUS.ABSENT
  ).length;
  const pendingCount = entries.filter((e) => e.status === 'pending').length;

  return {
    entries,
    presentCount,
    absentCount,
    pendingCount,
    totalStudents: entries.length,
    attendancePercentage: calculateAttendancePercentage(
      presentCount,
      entries.length
    ),
  };
}

function computeStudentMetricsForSessions(studentAccountId, classSessions, stateRecords) {
  const sessionIds = new Set(classSessions.map((s) => s.id));
  const total = classSessions.length;

  const presentSessionIds = new Set(
    stateRecords
      .filter(
        (r) =>
          sessionIds.has(r.sessionId) &&
          r.studentAccountId === studentAccountId &&
          r.status === ATTENDANCE_MARK_STATUS.PRESENT
      )
      .map((r) => r.sessionId)
  );

  const attended = presentSessionIds.size;
  const absent = Math.max(0, total - attended);

  return {
    attended,
    absent,
    total,
    percentage: calculateAttendancePercentage(attended, total),
  };
}

function buildClassAttendanceReportCsv({ classItem, sessions, studentReports }) {
  const subjectName = getClassSubjectLabel(classItem);
  const topic = getClassTopicLabel(classItem);

  const headerLines = [
    ['Subject Name', subjectName],
    ['Topic', topic],
    ['Total Sessions', String(sessions.length)],
    ['Generated At', new Date().toISOString()],
    [],
    [
      'Student Name',
      'Student ID',
      'Institutional Email',
      'Present',
      'Absent',
      'Total Sessions',
      'Attendance %',
    ],
  ];

  const rows = studentReports.map((student) => [
    student.name,
    student.studentId,
    student.email,
    String(student.attended),
    String(student.absent),
    String(student.total),
    student.percentage === null ? 'N/A' : `${student.percentage}%`,
  ]);

  const lines = [...headerLines, ...rows].map((cols) =>
    cols.map(escapeCsvCell).join(',')
  );

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

module.exports = {
  calculateAttendancePercentage,
  escapeCsvCell,
  mapStoreErrorToAppError,
  buildStudentLookup,
  getInstitutionStudentIds,
  computeSessionRemainingSeconds,
  summarizeSessionRoster,
  computeStudentMetricsForSessions,
  buildClassAttendanceReportCsv,
};
