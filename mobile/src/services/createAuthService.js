import { createMemoryAsyncStorage } from './local/asyncStorageClient.js';
import { createLocalAccountStore } from './local/localAccountStore.js';
import { createLocalAdminService } from './local/localAdminService.js';
import { createLocalAttendanceStore } from './local/localAttendanceStore.js';
import { createLocalAuthService } from './local/localAuthService.js';
import {
  DEFAULT_LOCAL_DEMO_STUDENT,
  DEFAULT_LOCAL_DEMO_TEACHER,
  ORIGINAL_ADMIN_IDENTITY,
  createLocalBootstrap,
} from './local/localBootstrap.js';
import { createLocalStudentImportService } from './local/localImportService.js';
import { ApiError, ROLES } from './local/localModels.js';
import { createLocalRevocationStore } from './local/localRevocationStore.js';
import { createLocalStudentService } from './local/localStudentService.js';
import { createLocalTeacherService } from './local/localTeacherService.js';

export { ApiError };

async function readUploadBytes(fileInput) {
  if (!fileInput) {
    return new Uint8Array(0);
  }
  if (fileInput.bytes instanceof Uint8Array) {
    return fileInput.bytes;
  }
  if (fileInput.buffer instanceof Uint8Array) {
    return fileInput.buffer;
  }
  if (fileInput.arrayBuffer instanceof ArrayBuffer) {
    return new Uint8Array(fileInput.arrayBuffer);
  }
  if (typeof fileInput.text === 'string') {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(fileInput.text);
    }
    const encoded = unescape(encodeURIComponent(fileInput.text));
    const arr = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i += 1) {
      arr[i] = encoded.charCodeAt(i);
    }
    return arr;
  }
  if (fileInput.blob && typeof fileInput.blob.arrayBuffer === 'function') {
    return new Uint8Array(await fileInput.blob.arrayBuffer());
  }
  if (fileInput.file && typeof fileInput.file.arrayBuffer === 'function') {
    return new Uint8Array(await fileInput.file.arrayBuffer());
  }
  if (fileInput.uri) {
    const { File } = await import('expo-file-system');
    const localFile = new File(fileInput.uri);
    const bytes = await localFile.bytes();
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  }
  return new Uint8Array(0);
}

/**
 * Creates the complete offline Averra service powered locally by AsyncStorage.
 */
export function createAuthService({
  storage = createMemoryAsyncStorage(),
  nowFn = () => Date.now(),
  adminIdentity = ORIGINAL_ADMIN_IDENTITY,
  adminConfig = null,
  demoConfig = {
    enabled: true,
    teacher: DEFAULT_LOCAL_DEMO_TEACHER,
    student: DEFAULT_LOCAL_DEMO_STUDENT,
  },
} = {}) {
  const accountStore = createLocalAccountStore(storage);
  const attendanceStore = createLocalAttendanceStore(storage, { nowFn });
  const revocationStore = createLocalRevocationStore(storage);

  const authEngine = createLocalAuthService({
    storage,
    store: accountStore,
    revocationStore,
  });
  const adminEngine = createLocalAdminService({ store: accountStore });
  const importEngine = createLocalStudentImportService({ store: accountStore });
  const teacherEngine = createLocalTeacherService({
    accounts: accountStore,
    attendance: attendanceStore,
    nowFn,
  });
  const studentEngine = createLocalStudentService({
    accounts: accountStore,
    attendance: attendanceStore,
    nowFn,
  });
  const bootstrap = createLocalBootstrap({
    storage,
    accountStore,
    attendanceStore,
    revocationStore,
    adminIdentity,
    adminConfig,
    demoConfig,
  });

  async function ready() {
    return bootstrap.ensureInitialized();
  }

  return {
    storageMode: 'async-storage',
    // Expose internal local stores for diagnostic/testing inspection without any network layer.
    _local: {
      accountStore,
      attendanceStore,
      revocationStore,
      ensureInitialized: ready,
      resetDemoEnvironment: () => bootstrap.resetDemoEnvironment(),
    },

    async resetDemoData(token) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return bootstrap.resetDemoEnvironment();
    },

    // --- Authentication ---
    async loginInstitution({ identifier, password }) {
      await ready();
      return authEngine.loginInstitution({ identifier, password });
    },
    async loginTeacher({ identifier, email, password }) {
      await ready();
      return authEngine.loginWithRole({
        identifier,
        email,
        password,
        expectedRole: ROLES.TEACHER,
      });
    },
    async loginStudent({ identifier, email, password }) {
      await ready();
      return authEngine.loginWithRole({
        identifier,
        email,
        password,
        expectedRole: ROLES.STUDENT,
      });
    },
    async loginAdmin({ identifier, email, password }) {
      await ready();
      return authEngine.loginWithRole({
        identifier,
        email,
        password,
        expectedRole: ROLES.ADMIN,
      });
    },
    async fetchCurrentUser(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token);
      return { user: sanitizedUser };
    },
    async changePassword({ token, currentPassword, newPassword }) {
      await ready();
      return authEngine.changePassword(token, { currentPassword, newPassword });
    },
    async logout(token) {
      await ready();
      return authEngine.logout(token);
    },

    // --- Admin Portal ---
    async fetchAdminDashboard(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.getDashboardSummary(sanitizedUser);
    },
    async fetchAdminSettings(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.getAdminSettings(sanitizedUser);
    },
    async updateAdminProfile(token, { name, email }) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.updateAdminProfile({
        adminId: sanitizedUser.id,
        name,
        email,
      });
    },
    async fetchAdminTeachers(token, { search = '', status = 'all' } = {}) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.listTeachers({ search, status });
    },
    async createAdminTeacher(token, { name, teacherId, email, password }) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.createTeacher({ name, teacherId, email, password });
    },
    async fetchAdminTeacherDetails(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.getTeacherById(accountId);
    },
    async activateAdminTeacher(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.updateAccountStatus({
        accountId,
        status: 'active',
        expectedRole: ROLES.TEACHER,
      });
    },
    async deactivateAdminTeacher(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.updateAccountStatus({
        accountId,
        status: 'inactive',
        expectedRole: ROLES.TEACHER,
      });
    },
    async resetAdminTeacherPassword(token, accountId, payload) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      const resolvedPassword =
        typeof payload === 'string' ? payload : payload?.newPassword;
      return adminEngine.resetAccountPassword({
        accountId,
        newPassword: resolvedPassword,
        expectedRole: ROLES.TEACHER,
      });
    },
    async fetchAdminStudents(
      token,
      { search = '', status = 'all', page = 1, limit = 25 } = {}
    ) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.listStudents({ search, status, page, limit });
    },
    async createAdminStudent(token, { name, year, series } = {}) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.createStudent({ name, year, series });
    },
    async fetchAdminStudentDetails(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.getStudentById(accountId);
    },
    async activateAdminStudent(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.updateAccountStatus({
        accountId,
        status: 'active',
        expectedRole: ROLES.STUDENT,
      });
    },
    async deactivateAdminStudent(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.updateAccountStatus({
        accountId,
        status: 'inactive',
        expectedRole: ROLES.STUDENT,
      });
    },
    async resetAdminStudentPassword(token, accountId) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return adminEngine.resetStudentPassword(accountId);
    },
    async extractBulkStudentImport(token, fileInput) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      const bytes = await readUploadBytes(fileInput);
      return importEngine.extractAndValidateFile({
        originalName: fileInput?.name || '',
        mimeType: fileInput?.mimeType || fileInput?.type || '',
        bytes,
      });
    },
    async validateBulkStudentImport(token, { records }) {
      await ready();
      await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return importEngine.validateRecords(records);
    },
    async commitBulkStudentImport(token, { records, idempotencyKey }) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return importEngine.commitImport({
        records,
        adminUser: sanitizedUser,
        idempotencyKey,
      });
    },
    async downloadBulkImportReport(token, reportId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return importEngine.getTemporaryReportCsv(reportId, sanitizedUser.id);
    },
    async clearBulkImportReport(token, reportId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.ADMIN]);
      return importEngine.clearTemporaryReport(reportId, sanitizedUser.id);
    },

    // --- Teacher Portal ---
    async fetchTeacherDashboard(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.getDashboardSummary(sanitizedUser);
    },
    async fetchTeacherClasses(token, { status = 'all', search = '' } = {}) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.listClasses(sanitizedUser, { status, search });
    },
    async createTeacherClass(token, { subjectName, topic }) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.createClass(sanitizedUser, { subjectName, topic });
    },
    async fetchTeacherClassDetails(token, classId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.getClassDetails(sanitizedUser, classId);
    },
    async updateTeacherClass(token, classId, updates) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.updateClass(sanitizedUser, classId, updates);
    },
    async deleteTeacherClass(token, classId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.deleteClass(sanitizedUser, classId);
    },
    async startTeacherAttendanceSession(
      token,
      classId,
      { rotationIntervalSeconds = 30 } = {}
    ) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.startAttendanceSession(sanitizedUser, classId, {
        rotationIntervalSeconds,
      });
    },
    async fetchTeacherSessionDetails(token, sessionId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.getSessionDetails(sanitizedUser, sessionId);
    },
    async rotateTeacherSessionCode(token, sessionId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.rotateSessionCode(sanitizedUser, sessionId);
    },
    async endTeacherAttendanceSession(token, sessionId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.endAttendanceSession(sanitizedUser, sessionId);
    },
    async correctTeacherAttendanceRecord(
      token,
      sessionId,
      studentId,
      { status, reason }
    ) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.correctAttendanceRecord(
        sanitizedUser,
        sessionId,
        studentId,
        { status, reason }
      );
    },
    async fetchTeacherClassReport(token, classId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.getClassAttendanceReport(sanitizedUser, classId);
    },
    async downloadTeacherClassReportCsv(token, classId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      const result = await teacherEngine.getClassAttendanceReport(sanitizedUser, classId, {
        format: 'csv',
      });
      return {
        text: result.csv,
        fileName: result.fileName,
      };
    },
    async fetchTeacherNotifications(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.getNotifications(sanitizedUser);
    },
    async markTeacherNotificationsRead(token, notificationIds = null) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.TEACHER]);
      return teacherEngine.markNotificationsRead(sanitizedUser, notificationIds);
    },

    // --- Student Portal ---
    async fetchStudentDashboard(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.getDashboard(sanitizedUser);
    },
    async fetchStudentClasses(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.listAvailableClasses(sanitizedUser);
    },
    async fetchStudentClassDetails(token, classId) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.getClassDetails(sanitizedUser, classId);
    },
    async fetchStudentActiveSessions(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.getActiveSessions(sanitizedUser);
    },
    async markStudentAttendance(token, sessionId, { code }) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.markAttendance(sanitizedUser, sessionId, { code });
    },
    async fetchStudentAttendanceHistory(token, { classId = '', status = 'all' } = {}) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.getAttendanceHistory(sanitizedUser, { classId, status });
    },
    async fetchStudentNotifications(token) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.getNotifications(sanitizedUser);
    },
    async markStudentNotificationsRead(token, notificationIds = null) {
      await ready();
      const { sanitizedUser } = await authEngine.authenticateToken(token, [ROLES.STUDENT]);
      return studentEngine.markNotificationsRead(sanitizedUser, notificationIds);
    },
  };
}
