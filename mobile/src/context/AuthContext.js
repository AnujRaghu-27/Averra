import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { authService } from '../services/authService';
import { sessionStorage } from '../services/sessionStorage';

const AuthContext = createContext(null);

function isAuthInvalidError(error) {
  return (
    error?.status === 401 ||
    error?.status === 403 ||
    error?.code === 'ACCOUNT_INACTIVE' ||
    error?.code === 'TOKEN_REVOKED' ||
    error?.code === 'INVALID_TOKEN' ||
    error?.code === 'FORBIDDEN'
  );
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [studentSession, setStudentSession] = useState(null);
  const [adminSession, setAdminSession] = useState(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState('');

  const appStateRef = useRef(AppState.currentState);

  const clearLocalSession = useCallback(async () => {
    setSession(null);
    await sessionStorage.clearToken().catch(() => {});
  }, []);

  const clearStudentSession = useCallback(async () => {
    setStudentSession(null);
    await sessionStorage.clearStudentToken().catch(() => {});
  }, []);

  const clearAdminSession = useCallback(async () => {
    setAdminSession(null);
    await sessionStorage.clearAdminToken().catch(() => {});
  }, []);

  const restoreSessions = useCallback(async () => {
    setRestoreError('');

    try {
      // 1. Restore Admin session separately and verify Admin role against local storage.
      const storedAdminToken = await sessionStorage.getAdminToken();
      if (storedAdminToken) {
        try {
          const adminData = await authService.fetchAdminDashboard(storedAdminToken);
          const adminUser = adminData?.admin;

          if (adminUser?.role === 'admin' && adminUser?.status === 'active') {
            setAdminSession({
              token: storedAdminToken,
              user: adminUser,
            });
            setSession(null);
            setStudentSession(null);
            return;
          }
          await sessionStorage.clearAdminToken().catch(() => {});
        } catch (error) {
          if (isAuthInvalidError(error)) {
            await sessionStorage.clearAdminToken().catch(() => {});
          } else if (error?.isNetworkError) {
            setRestoreError(error.message);
          }
        }
      }

      // 2. Restore Student session separately and verify Student role/status against local storage.
      const storedStudentToken = await sessionStorage.getStudentToken();
      if (storedStudentToken) {
        try {
          const studentData = await authService.fetchCurrentUser(storedStudentToken);
          const studentUser = studentData?.user;

          if (studentUser?.role === 'student' && studentUser?.status === 'active') {
            setStudentSession({
              token: storedStudentToken,
              user: studentUser,
              requiresPasswordChange: false,
            });
            setSession(null);
            setAdminSession(null);
            return;
          }
          await sessionStorage.clearStudentToken().catch(() => {});
        } catch (error) {
          if (isAuthInvalidError(error)) {
            await sessionStorage.clearStudentToken().catch(() => {});
          } else if (error?.isNetworkError) {
            setRestoreError(error.message);
          }
        }
      }

      // 3. Restore Teacher session if neither Admin nor Student session is active.
      const storedToken = await sessionStorage.getToken();
      if (!storedToken) {
        return;
      }

      const data = await authService.fetchCurrentUser(storedToken);
      const user = data?.user;

      if (!user || user.role !== 'teacher' || user.status !== 'active') {
        await sessionStorage.clearToken().catch(() => {});
        return;
      }

      setSession({
        token: storedToken,
        user,
        requiresPasswordChange: false,
      });
      setStudentSession(null);
      setAdminSession(null);
    } catch (error) {
      if (isAuthInvalidError(error)) {
        await sessionStorage.clearToken().catch(() => {});
      } else if (error?.isNetworkError) {
        setRestoreError(error.message);
      }
      setSession(null);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function runInitialRestore() {
      try {
        await restoreSessions();
      } finally {
        if (isMounted) {
          setIsRestoring(false);
        }
      }
    }

    runInitialRestore();

    return () => {
      isMounted = false;
    };
  }, [restoreSessions]);

  // Re-validate active session when the app returns to foreground so expired/revoked/deactivated tokens are caught promptly.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextAppState) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextAppState;

      const returningToForeground =
        (previousState === 'background' || previousState === 'inactive') &&
        nextAppState === 'active';

      if (!returningToForeground) {
        return;
      }

      if (adminSession?.token) {
        try {
          const data = await authService.fetchAdminDashboard(adminSession.token);
          if (data?.admin?.role !== 'admin') {
            await clearAdminSession();
          }
        } catch (error) {
          if (isAuthInvalidError(error)) {
            await clearAdminSession();
          }
        }
        return;
      }

      if (studentSession?.token) {
        try {
          const data = await authService.fetchCurrentUser(studentSession.token);
          const user = data?.user;
          if (!user || user.role !== 'student' || user.status !== 'active') {
            await clearStudentSession();
          } else {
            setStudentSession((prev) =>
              prev
                ? {
                    ...prev,
                    user,
                    requiresPasswordChange: false,
                  }
                : prev
            );
          }
        } catch (error) {
          if (isAuthInvalidError(error)) {
            await clearStudentSession();
          }
        }
        return;
      }

      if (session?.token) {
        try {
          const data = await authService.fetchCurrentUser(session.token);
          const user = data?.user;
          if (!user || user.role !== 'teacher' || user.status !== 'active') {
            await clearLocalSession();
          } else {
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    user,
                    requiresPasswordChange: false,
                  }
                : prev
            );
          }
        } catch (error) {
          if (isAuthInvalidError(error)) {
            await clearLocalSession();
          }
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [
    adminSession?.token,
    clearAdminSession,
    clearLocalSession,
    clearStudentSession,
    session?.token,
    studentSession?.token,
  ]);

  /**
   * Shared Institution login for Admins and Teachers.
   * Role is strictly determined by the authenticated local account record.
   */
  const signInInstitution = useCallback(
    async ({ identifier, password }) => {
      const data = await authService.loginInstitution({ identifier, password });
      const role = data?.user?.role;

      if (role === 'admin') {
        if (data.user.status !== 'active') {
          throw new Error('Administrator account is inactive.');
        }

        await clearLocalSession();
        await clearStudentSession();
        const nextAdminSession = {
          token: data.token,
          user: data.user,
        };
        await sessionStorage.saveAdminToken(data.token);
        setAdminSession(nextAdminSession);

        return {
          role: 'admin',
          requiresPasswordChange: false,
          user: data.user,
        };
      }

      if (role === 'teacher') {
        await clearAdminSession();
        await clearStudentSession();
        const nextTeacherSession = {
          token: data.token,
          user: data.user,
          requiresPasswordChange: false,
        };
        await sessionStorage.saveToken(data.token);
        setSession(nextTeacherSession);

        return {
          role: 'teacher',
          requiresPasswordChange: false,
          user: data.user,
        };
      }

      throw new Error('Unsupported account role for Institution Login.');
    },
    [clearAdminSession, clearLocalSession, clearStudentSession]
  );

  const signInStudent = useCallback(
    async ({ identifier, password }) => {
      const data = await authService.loginStudent({ identifier, password });
      if (data?.user?.role !== 'student' || data?.user?.status !== 'active') {
        throw new Error('Active Student account is required.');
      }

      await clearAdminSession();
      await clearLocalSession();

      const nextStudentSession = {
        token: data.token,
        user: data.user,
        requiresPasswordChange: false,
      };

      await sessionStorage.saveStudentToken(data.token);
      setStudentSession(nextStudentSession);

      return {
        role: 'student',
        requiresPasswordChange: false,
        user: data.user,
      };
    },
    [clearAdminSession, clearLocalSession]
  );

  const verifyAdminAccess = useCallback(async () => {
    if (!adminSession?.token) {
      throw new Error('Admin authentication required.');
    }

    try {
      const data = await authService.fetchAdminDashboard(adminSession.token);
      if (data?.admin?.role !== 'admin') {
        await clearAdminSession();
        throw new Error('Administrator privileges are required.');
      }

      setAdminSession((prev) =>
        prev
          ? {
              ...prev,
              user: data.admin,
            }
          : prev
      );

      return data;
    } catch (error) {
      if (isAuthInvalidError(error)) {
        await clearAdminSession();
      }
      throw error;
    }
  }, [adminSession?.token, clearAdminSession]);

  const signOutAdmin = useCallback(async () => {
    const activeToken = adminSession?.token;
    await clearAdminSession();
    if (activeToken) {
      await authService.logout(activeToken).catch(() => {});
    }
  }, [adminSession?.token, clearAdminSession]);

  const completePasswordChange = useCallback(
    async ({ currentPassword, newPassword }) => {
      const activeRole =
        adminSession?.token && adminSession?.user?.role === 'admin'
          ? 'admin'
          : studentSession?.token && studentSession?.user?.role === 'student'
            ? 'student'
            : session?.token && session?.user?.role === 'teacher'
              ? 'teacher'
              : null;

      const activeToken =
        activeRole === 'admin'
          ? adminSession.token
          : activeRole === 'student'
            ? studentSession.token
            : session?.token;

      if (!activeRole || !activeToken) {
        throw new Error('No active session.');
      }

      try {
        const data = await authService.changePassword({
          token: activeToken,
          currentPassword,
          newPassword,
        });

        const nextState = {
          token: data.token,
          user: data.user,
          requiresPasswordChange: false,
        };

        if (activeRole === 'admin') {
          await sessionStorage.saveAdminToken(data.token);
          setAdminSession({
            token: data.token,
            user: data.user,
          });
        } else if (activeRole === 'student') {
          await sessionStorage.saveStudentToken(data.token);
          setStudentSession(nextState);
        } else {
          await sessionStorage.saveToken(data.token);
          setSession(nextState);
        }

        return nextState;
      } catch (error) {
        if (isAuthInvalidError(error) && error?.status === 401 && error?.code !== 'INVALID_CREDENTIALS') {
          if (activeRole === 'admin') {
            await clearAdminSession();
          } else if (activeRole === 'student') {
            await clearStudentSession();
          } else {
            await clearLocalSession();
          }
        }
        throw error;
      }
    },
    [
      adminSession?.token,
      adminSession?.user?.role,
      clearAdminSession,
      clearLocalSession,
      clearStudentSession,
      session?.token,
      session?.user?.role,
      studentSession?.token,
      studentSession?.user?.role,
    ]
  );

  const updateAdminProfile = useCallback(
    async ({ name, email }) => {
      if (!adminSession?.token) {
        throw new Error('Admin authentication required.');
      }

      try {
        const data = await authService.updateAdminProfile(adminSession.token, {
          name,
          email,
        });
        if (data?.admin) {
          setAdminSession((prev) =>
            prev
              ? {
                  ...prev,
                  user: data.admin,
                }
              : prev
          );
        }
        return data;
      } catch (error) {
        if (isAuthInvalidError(error)) {
          await clearAdminSession();
        }
        throw error;
      }
    },
    [adminSession?.token, clearAdminSession]
  );

  const verifyTeacherAccess = useCallback(async () => {
    if (!session?.token) {
      throw new Error('Authentication required.');
    }

    try {
      const data = await authService.fetchTeacherDashboard(session.token);
      if (data?.teacher) {
        setSession((prev) =>
          prev
            ? {
                ...prev,
                user: data.teacher,
                requiresPasswordChange: false,
              }
            : prev
        );
      }
      return data;
    } catch (error) {
      if (isAuthInvalidError(error)) {
        await clearLocalSession();
      }
      throw error;
    }
  }, [clearLocalSession, session?.token]);

  const verifyStudentAccess = useCallback(async () => {
    if (!studentSession?.token) {
      throw new Error('Student authentication required.');
    }

    try {
      const data = await authService.fetchStudentDashboard(studentSession.token);
      if (data?.student) {
        setStudentSession((prev) =>
          prev
            ? {
                ...prev,
                user: data.student,
                requiresPasswordChange: false,
              }
            : prev
        );
      }
      return data;
    } catch (error) {
      if (isAuthInvalidError(error)) {
        await clearStudentSession();
      }
      throw error;
    }
  }, [clearStudentSession, studentSession?.token]);

  const signOut = useCallback(async () => {
    const activeToken = session?.token;
    await clearLocalSession();
    if (activeToken) {
      await authService.logout(activeToken).catch(() => {});
    }
  }, [clearLocalSession, session?.token]);

  const signOutStudent = useCallback(async () => {
    const activeToken = studentSession?.token;
    await clearStudentSession();
    if (activeToken) {
      await authService.logout(activeToken).catch(() => {});
    }
  }, [clearStudentSession, studentSession?.token]);

  return (
    <AuthContext.Provider
      value={{
        session,
        studentSession,
        adminSession,
        user: session?.user || null,
        studentUser: studentSession?.user || null,
        adminUser: adminSession?.user || null,
        isAuthenticated: Boolean(session?.token && session?.user),
        isStudentAuthenticated: Boolean(studentSession?.token && studentSession?.user),
        isAdminAuthenticated: Boolean(adminSession?.token && adminSession?.user),
        isRestoring,
        restoreError,
        retryRestore: restoreSessions,
        signInInstitution,
        signInStudent,
        verifyAdminAccess,
        updateAdminProfile,
        signOutAdmin,
        clearAdminSession,
        completePasswordChange,
        verifyTeacherAccess,
        verifyStudentAccess,
        signOut,
        signOutStudent,
        clearLocalSession,
        clearStudentSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
