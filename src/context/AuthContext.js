import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authService } from '../services/authService';
import { sessionStorage } from '../services/sessionStorage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [adminSession, setAdminSession] = useState(null);
  const [isRestoring, setIsRestoring] = useState(true);

  const clearLocalSession = useCallback(async () => {
    setSession(null);
    await sessionStorage.clearToken().catch(() => {});
  }, []);

  const clearAdminSession = useCallback(async () => {
    setAdminSession(null);
    await sessionStorage.clearAdminToken().catch(() => {});
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function restoreSessions() {
      try {
        // 1. Restore Admin session separately and verify Admin role with backend.
        const storedAdminToken = await sessionStorage.getAdminToken();
        if (storedAdminToken) {
          try {
            const adminData = await authService.fetchAdminDashboard(storedAdminToken);
            const adminUser = adminData?.admin;

            if (adminUser?.role === 'admin' && adminUser?.status === 'active') {
              if (isMounted) {
                setAdminSession({
                  token: storedAdminToken,
                  user: adminUser,
                });
              }
              return;
            }
            await sessionStorage.clearAdminToken().catch(() => {});
          } catch (error) {
            if (error?.status === 401 || error?.status === 403) {
              await sessionStorage.clearAdminToken().catch(() => {});
            }
          }
        }

        // 2. Restore regular Teacher session if no Admin session is active.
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

        if (isMounted) {
          setSession({
            token: storedToken,
            user,
            requiresPasswordChange: Boolean(user.mustChangePassword),
          });
        }
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await sessionStorage.clearToken().catch(() => {});
        }
        if (isMounted) {
          setSession(null);
        }
      } finally {
        if (isMounted) {
          setIsRestoring(false);
        }
      }
    }

    restoreSessions();

    return () => {
      isMounted = false;
    };
  }, []);

  /**
   * Shared Institution login for Admins and Teachers.
   * Role is strictly determined by the authenticated backend response.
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
        const nextTeacherSession = {
          token: data.token,
          user: data.user,
          requiresPasswordChange: Boolean(data.requiresPasswordChange),
        };
        await sessionStorage.saveToken(data.token);
        setSession(nextTeacherSession);

        return {
          role: 'teacher',
          requiresPasswordChange: nextTeacherSession.requiresPasswordChange,
          user: data.user,
        };
      }

      throw new Error('Unsupported account role for Institution Login.');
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
      if (
        error?.status === 401 ||
        error?.status === 403 ||
        error?.code === 'ACCOUNT_INACTIVE' ||
        error?.code === 'FORBIDDEN'
      ) {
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
      if (!session?.token) {
        throw new Error('No active session.');
      }

      const data = await authService.changePassword({
        token: session.token,
        currentPassword,
        newPassword,
      });

      const nextSession = {
        token: data.token,
        user: data.user,
        requiresPasswordChange: Boolean(data.user?.mustChangePassword),
      };

      await sessionStorage.saveToken(data.token);
      setSession(nextSession);

      return nextSession;
    },
    [session?.token]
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
                requiresPasswordChange: Boolean(data.teacher.mustChangePassword),
              }
            : prev
        );
      }
      return data;
    } catch (error) {
      if (
        error?.status === 401 ||
        error?.code === 'ACCOUNT_INACTIVE' ||
        error?.code === 'FORBIDDEN'
      ) {
        await clearLocalSession();
      }
      throw error;
    }
  }, [clearLocalSession, session?.token]);

  const signOut = useCallback(async () => {
    const activeToken = session?.token;
    await clearLocalSession();
    if (activeToken) {
      await authService.logout(activeToken).catch(() => {});
    }
  }, [clearLocalSession, session?.token]);

  return (
    <AuthContext.Provider
      value={{
        session,
        adminSession,
        user: session?.user || null,
        adminUser: adminSession?.user || null,
        isAuthenticated: Boolean(session?.token && session?.user),
        isAdminAuthenticated: Boolean(adminSession?.token && adminSession?.user),
        isRestoring,
        signInInstitution,
        verifyAdminAccess,
        signOutAdmin,
        clearAdminSession,
        completePasswordChange,
        verifyTeacherAccess,
        signOut,
        clearLocalSession,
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
