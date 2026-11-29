export class ApiError extends Error {
  constructor(
    message,
    { status = 0, code = 'UNKNOWN_ERROR', isNetworkError = false, isTimeout = false } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
    this.isTimeout = isTimeout;
  }
}

export function createAuthService({
  baseUrl,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
} = {}) {
  if (!baseUrl) {
    throw new Error('baseUrl is required for authService.');
  }

  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');

  async function executeAttempt(
    path,
    {
      method = 'GET',
      body,
      rawBody,
      token,
      extraHeaders = {},
      responseType = 'json',
      requestTimeoutMs = timeoutMs,
    }
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);

    const headers = {
      Accept:
        responseType === 'text'
          ? 'text/csv, text/plain, application/json'
          : 'application/json',
      ...extraHeaders,
    };

    if (body !== undefined && rawBody === undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const requestBody =
      rawBody !== undefined
        ? rawBody
        : body !== undefined
          ? JSON.stringify(body)
          : undefined;

    let response;
    try {
      response = await fetchImpl(`${normalizedBaseUrl}${path}`, {
        method,
        headers,
        body: requestBody,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      const timedOut = error?.name === 'AbortError';
      throw new ApiError(
        timedOut
          ? 'Request timed out while contacting the Averra server. Please try again.'
          : 'Unable to reach the Averra server. Please check your connection and try again.',
        {
          status: 0,
          code: timedOut ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
          isNetworkError: true,
          isTimeout: timedOut,
        }
      );
    }

    clearTimeout(timer);

    if (!response.ok) {
      let errorPayload = null;
      try {
        errorPayload = await response.json();
      } catch {
        errorPayload = null;
      }

      const errorMessage =
        errorPayload?.error?.message ||
        `Request failed with status ${response.status}.`;
      const errorCode = errorPayload?.error?.code || 'API_ERROR';

      throw new ApiError(errorMessage, {
        status: response.status,
        code: errorCode,
        isNetworkError: false,
      });
    }

    if (responseType === 'text') {
      const text = await response.text();
      const disposition = response.headers?.get?.('content-disposition') || '';
      const nameMatch = /filename="([^"]+)"/i.exec(disposition);
      return {
        text,
        fileName: nameMatch ? nameMatch[1] : 'averra-export.csv',
      };
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    return payload;
  }

  async function request(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    // Safe GET requests retry once automatically on transient network/timeout glitches.
    const maxRetries =
      typeof options.retries === 'number'
        ? options.retries
        : method === 'GET'
          ? 1
          : 0;

    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await executeAttempt(path, options);
      } catch (error) {
        lastError = error;
        const canRetry = Boolean(error?.isNetworkError) && attempt < maxRetries;
        if (!canRetry) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }

    throw lastError;
  }

  return {
    baseUrl: normalizedBaseUrl,
    loginInstitution({ identifier, password }) {
      return request('/api/auth/institution/login', {
        method: 'POST',
        body: { identifier, password },
      });
    },
    loginTeacher({ identifier, email, password }) {
      return request('/api/auth/teacher/login', {
        method: 'POST',
        body: { identifier, email, password },
      });
    },
    loginStudent({ identifier, email, password }) {
      return request('/api/auth/student/login', {
        method: 'POST',
        body: { identifier, email, password },
      });
    },
    loginAdmin({ identifier, email, password }) {
      return request('/api/auth/admin/login', {
        method: 'POST',
        body: { identifier, email, password },
      });
    },
    fetchCurrentUser(token) {
      return request('/api/auth/me', {
        method: 'GET',
        token,
      });
    },
    fetchAdminDashboard(token) {
      return request('/api/admin/dashboard', {
        method: 'GET',
        token,
      });
    },
    fetchAdminSettings(token) {
      return request('/api/admin/settings', {
        method: 'GET',
        token,
      });
    },
    updateAdminProfile(token, { name, email }) {
      return request('/api/admin/profile', {
        method: 'PATCH',
        token,
        body: { name, email },
      });
    },
    fetchAdminTeachers(token, { search = '', status = 'all' } = {}) {
      const params = new URLSearchParams();
      if (search && search.trim()) {
        params.set('search', search.trim());
      }
      if (status && status !== 'all') {
        params.set('status', status);
      }
      const query = params.toString();
      return request(`/api/admin/teachers${query ? `?${query}` : ''}`, {
        method: 'GET',
        token,
      });
    },
    createAdminTeacher(token, { name, teacherId, email, password }) {
      return request('/api/admin/teachers', {
        method: 'POST',
        token,
        body: { name, teacherId, email, password },
      });
    },
    fetchAdminTeacherDetails(token, accountId) {
      return request(`/api/admin/teachers/${encodeURIComponent(accountId)}`, {
        method: 'GET',
        token,
      });
    },
    activateAdminTeacher(token, accountId) {
      return request(`/api/admin/teachers/${encodeURIComponent(accountId)}/activate`, {
        method: 'PATCH',
        token,
      });
    },
    deactivateAdminTeacher(token, accountId) {
      return request(`/api/admin/teachers/${encodeURIComponent(accountId)}/deactivate`, {
        method: 'PATCH',
        token,
      });
    },
    resetAdminTeacherPassword(token, accountId, payload) {
      const resolvedPassword =
        typeof payload === 'string' ? payload : payload?.newPassword;
      return request(
        `/api/admin/teachers/${encodeURIComponent(accountId)}/reset-password`,
        {
          method: 'POST',
          token,
          body: { newPassword: resolvedPassword },
        }
      );
    },
    fetchAdminStudents(token, { search = '', status = 'all', page = 1, limit = 25 } = {}) {
      const params = new URLSearchParams();
      if (search && search.trim()) {
        params.set('search', search.trim());
      }
      if (status && status !== 'all') {
        params.set('status', status);
      }
      if (page) {
        params.set('page', String(page));
      }
      if (limit) {
        params.set('limit', String(limit));
      }
      const query = params.toString();
      return request(`/api/admin/students${query ? `?${query}` : ''}`, {
        method: 'GET',
        token,
      });
    },
    createAdminStudent(token, { name }) {
      return request('/api/admin/students', {
        method: 'POST',
        token,
        body: { name },
      });
    },
    fetchAdminStudentDetails(token, accountId) {
      return request(`/api/admin/students/${encodeURIComponent(accountId)}`, {
        method: 'GET',
        token,
      });
    },
    activateAdminStudent(token, accountId) {
      return request(`/api/admin/students/${encodeURIComponent(accountId)}/activate`, {
        method: 'PATCH',
        token,
      });
    },
    deactivateAdminStudent(token, accountId) {
      return request(`/api/admin/students/${encodeURIComponent(accountId)}/deactivate`, {
        method: 'PATCH',
        token,
      });
    },
    resetAdminStudentPassword(token, accountId) {
      return request(
        `/api/admin/students/${encodeURIComponent(accountId)}/reset-password`,
        {
          method: 'POST',
          token,
        }
      );
    },
    extractBulkStudentImport(token, fileInput) {
      const formData = new FormData();
      if (fileInput?.blob) {
        formData.append('file', fileInput.blob, fileInput.name);
      } else {
        formData.append('file', {
          uri: fileInput.uri,
          name: fileInput.name,
          type: fileInput.mimeType || 'application/octet-stream',
        });
      }

      return request('/api/admin/students/import/extract', {
        method: 'POST',
        token,
        rawBody: formData,
        requestTimeoutMs: 60000,
      });
    },
    validateBulkStudentImport(token, { records }) {
      return request('/api/admin/students/import/validate', {
        method: 'POST',
        token,
        body: { records },
        requestTimeoutMs: 30000,
      });
    },
    commitBulkStudentImport(token, { records, idempotencyKey }) {
      return request('/api/admin/students/import/commit', {
        method: 'POST',
        token,
        body: { records, idempotencyKey },
        requestTimeoutMs: 60000,
      });
    },
    downloadBulkImportReport(token, reportId) {
      return request(
        `/api/admin/students/import/reports/${encodeURIComponent(reportId)}`,
        {
          method: 'GET',
          token,
          responseType: 'text',
        }
      );
    },
    clearBulkImportReport(token, reportId) {
      return request(
        `/api/admin/students/import/reports/${encodeURIComponent(reportId)}`,
        {
          method: 'DELETE',
          token,
        }
      );
    },

    // --- Teacher Portal ---
    fetchTeacherDashboard(token) {
      return request('/api/teacher/dashboard', {
        method: 'GET',
        token,
      });
    },
    fetchTeacherClasses(token, { status = 'all', search = '' } = {}) {
      const params = new URLSearchParams();
      if (status && status !== 'all') {
        params.set('status', status);
      }
      if (search && search.trim()) {
        params.set('search', search.trim());
      }
      const query = params.toString();
      return request(`/api/teacher/classes${query ? `?${query}` : ''}`, {
        method: 'GET',
        token,
      });
    },
    createTeacherClass(token, { subjectName, topic }) {
      return request('/api/teacher/classes', {
        method: 'POST',
        token,
        body: { subjectName, topic },
      });
    },
    fetchTeacherClassDetails(token, classId) {
      return request(`/api/teacher/classes/${encodeURIComponent(classId)}`, {
        method: 'GET',
        token,
      });
    },
    updateTeacherClass(token, classId, updates) {
      return request(`/api/teacher/classes/${encodeURIComponent(classId)}`, {
        method: 'PATCH',
        token,
        body: updates,
      });
    },
    deleteTeacherClass(token, classId) {
      return request(`/api/teacher/classes/${encodeURIComponent(classId)}`, {
        method: 'DELETE',
        token,
      });
    },
    startTeacherAttendanceSession(token, classId, { rotationIntervalSeconds = 30 } = {}) {
      return request(
        `/api/teacher/classes/${encodeURIComponent(classId)}/sessions`,
        {
          method: 'POST',
          token,
          body: { rotationIntervalSeconds },
        }
      );
    },
    fetchTeacherSessionDetails(token, sessionId) {
      return request(
        `/api/teacher/attendance-sessions/${encodeURIComponent(sessionId)}`,
        {
          method: 'GET',
          token,
        }
      );
    },
    rotateTeacherSessionCode(token, sessionId) {
      return request(
        `/api/teacher/attendance-sessions/${encodeURIComponent(sessionId)}/rotate`,
        {
          method: 'POST',
          token,
        }
      );
    },
    endTeacherAttendanceSession(token, sessionId) {
      return request(
        `/api/teacher/attendance-sessions/${encodeURIComponent(sessionId)}/end`,
        {
          method: 'POST',
          token,
        }
      );
    },
    correctTeacherAttendanceRecord(token, sessionId, studentId, { status, reason }) {
      return request(
        `/api/teacher/attendance-sessions/${encodeURIComponent(sessionId)}/records/${encodeURIComponent(studentId)}`,
        {
          method: 'PATCH',
          token,
          body: { status, reason },
        }
      );
    },
    fetchTeacherClassReport(token, classId) {
      return request(
        `/api/teacher/classes/${encodeURIComponent(classId)}/reports`,
        {
          method: 'GET',
          token,
        }
      );
    },
    downloadTeacherClassReportCsv(token, classId) {
      return request(
        `/api/teacher/classes/${encodeURIComponent(classId)}/reports?format=csv`,
        {
          method: 'GET',
          token,
          responseType: 'text',
        }
      );
    },
    fetchTeacherNotifications(token) {
      return request('/api/teacher/notifications', {
        method: 'GET',
        token,
      });
    },
    markTeacherNotificationsRead(token, notificationIds = null) {
      return request('/api/teacher/notifications/read', {
        method: 'POST',
        token,
        body: { notificationIds },
      });
    },

    // --- Student Portal ---
    fetchStudentDashboard(token) {
      return request('/api/student/dashboard', {
        method: 'GET',
        token,
      });
    },
    fetchStudentClasses(token) {
      return request('/api/student/classes', {
        method: 'GET',
        token,
      });
    },
    fetchStudentClassDetails(token, classId) {
      return request(`/api/student/classes/${encodeURIComponent(classId)}`, {
        method: 'GET',
        token,
      });
    },
    fetchStudentActiveSessions(token) {
      return request('/api/student/attendance-sessions/active', {
        method: 'GET',
        token,
      });
    },
    markStudentAttendance(token, sessionId, { code }) {
      return request(
        `/api/student/attendance-sessions/${encodeURIComponent(sessionId)}/mark`,
        {
          method: 'POST',
          token,
          body: { code },
        }
      );
    },
    fetchStudentAttendanceHistory(token, { classId = '', status = 'all' } = {}) {
      const params = new URLSearchParams();
      if (classId) {
        params.set('classId', classId);
      }
      if (status && status !== 'all') {
        params.set('status', status);
      }
      const query = params.toString();
      return request(`/api/student/attendance${query ? `?${query}` : ''}`, {
        method: 'GET',
        token,
      });
    },
    fetchStudentNotifications(token) {
      return request('/api/student/notifications', {
        method: 'GET',
        token,
      });
    },
    markStudentNotificationsRead(token, notificationIds = null) {
      return request('/api/student/notifications/read', {
        method: 'POST',
        token,
        body: { notificationIds },
      });
    },

    changePassword({ token, currentPassword, newPassword }) {
      return request('/api/auth/change-password', {
        method: 'POST',
        token,
        body: { currentPassword, newPassword },
      });
    },
    logout(token) {
      return request('/api/auth/logout', {
        method: 'POST',
        token,
      });
    },
  };
}
