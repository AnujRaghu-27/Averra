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

  async function request(path, { method = 'GET', body, token } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers = {
      Accept: 'application/json',
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetchImpl(`${normalizedBaseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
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

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const errorMessage =
        payload?.error?.message ||
        `Request failed with status ${response.status}.`;
      const errorCode = payload?.error?.code || 'API_ERROR';

      throw new ApiError(errorMessage, {
        status: response.status,
        code: errorCode,
        isNetworkError: false,
      });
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
