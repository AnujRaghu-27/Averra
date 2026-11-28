import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authService } from '../services/authService';
import { sessionStorage } from '../services/sessionStorage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [isRestoring, setIsRestoring] = useState(true);

  const clearLocalSession = useCallback(async () => {
    setSession(null);
    await sessionStorage.clearToken().catch(() => {});
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      try {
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

    restoreSession();

    return () => {
      isMounted = false;
    };
  }, []);

  const signInTeacher = useCallback(async ({ identifier, password }) => {
    const data = await authService.loginTeacher({ identifier, password });
    const nextSession = {
      token: data.token,
      user: data.user,
      requiresPasswordChange: Boolean(data.requiresPasswordChange),
    };

    await sessionStorage.saveToken(data.token);
    setSession(nextSession);

    return nextSession;
  }, []);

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
      if (error?.status === 401 || error?.code === 'ACCOUNT_INACTIVE' || error?.code === 'FORBIDDEN') {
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
        user: session?.user || null,
        isAuthenticated: Boolean(session?.token && session?.user),
        isRestoring,
        signInTeacher,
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
