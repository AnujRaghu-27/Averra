export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN_ERROR', isNetworkError = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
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

  async function request(
    path,
    {
      method = 'GET',
      body,
      rawBody,
      token,
      extraHeaders = {},
      responseType = 'json',
      requestTimeoutMs = timeoutMs,
    } = {}
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);

    const headers = {
      Accept: responseType === 'text' ? 'text/csv, text/plain, application/json' : 'application/json',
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
    } catch {
      clearTimeout(timer);
      throw new ApiError(
        'Unable to reach the Averra server. Please check your connection and try again.',
        {
          status: 0,
          code: 'NETWORK_ERROR',
          isNetworkError: true,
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
        fileName: nameMatch ? nameMatch[1] : 'averra-student-import-report.csv',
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

  return {
    baseUrl: normalizedBaseUrl,
    loginInstitution({ identifier, password }) {
      return request('/api/auth/institution/login', {
        method: 'POST',
        body: { identifier, password },
      });
    },
    loginTeacher({ identifier, password }) {
      return request('/api/auth/teacher/login', {
        method: 'POST',
        body: { identifier, password },
      });
    },
    loginStudent({ identifier, password }) {
      return request('/api/auth/student/login', {
        method: 'POST',
        body: { identifier, password },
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
    fetchAdminTeachers(token, { search = '', status = 'all' } = {}) {
      const params = new URLSearchParams();
      if (typeof search === 'string' && search.trim()) {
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
    resetAdminTeacherPassword(token, accountId, { newPassword }) {
      return request(
        `/api/admin/teachers/${encodeURIComponent(accountId)}/reset-password`,
        {
          method: 'POST',
          token,
          body: { newPassword },
        }
      );
    },
    fetchAdminStudents(token, { search = '', status = 'all', page = 1, limit = 25 } = {}) {
      const params = new URLSearchParams();
      if (typeof search === 'string' && search.trim()) {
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
    fetchTeacherDashboard(token) {
      return request('/api/teacher/dashboard', {
        method: 'GET',
        token,
      });
    },
    fetchStudentDashboard(token) {
      return request('/api/student/dashboard', {
        method: 'GET',
        token,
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
