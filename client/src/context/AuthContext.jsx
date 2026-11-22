import React, { createContext, useContext, useEffect, useState } from 'react';
import { authService } from '../services/auth.service';
import { connectSocket, disconnectSocket, setupSocketLifecycle } from '../services/socket';
import { setAuthToken, clearAuthToken, getAuthToken } from '../utils/tokenStorage';
import { clearSecureMediaCache } from '../services/mediaService';
import { activityTracker } from '../services/activity.service';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Kích hoạt lắng nghe vòng đời ứng dụng trên di động (Safari iOS resume/online/unlock)
  useEffect(() => {
    const cleanupLifecycle = setupSocketLifecycle();
    return cleanupLifecycle;
  }, []);

  // Khởi tạo: Kiểm tra phiên làm việc từ HTTP-only cookie hoặc token qua GET /api/auth/me
  useEffect(() => {
    let isMounted = true;

    const checkAuth = async () => {
      try {
        const data = await authService.getMe();
        if (isMounted && data.success && data.user) {
          if (data.token) {
            setAuthToken(data.token);
          }
          setUser(data.user);
          connectSocket(data.token || getAuthToken());
        }
      } catch (err) {
        if (isMounted) {
          clearSecureMediaCache();
          setUser(null);
          // Nếu phiên không hợp lệ thì xóa token cũ
          clearAuthToken();
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    checkAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  // Tự động kết nối/ngắt kết nối Socket.IO và theo dõi phiên hoạt động theo trạng thái đăng nhập
  useEffect(() => {
    if (user) {
      connectSocket();
      activityTracker.start();
    } else {
      disconnectSocket();
      activityTracker.stop();
    }
  }, [user]);

  const login = async (credentials) => {
    const data = await authService.login(credentials);
    if (data.success && data.user) {
      if (data.token) {
        setAuthToken(data.token);
      }
      activityTracker.markFreshLogin();
      setUser(data.user);
      connectSocket(data.token);
    }
    return data;
  };

  const loginWithGoogle = async (idToken) => {
    const data = await authService.loginWithGoogle(idToken);
    if (data.success && data.user) {
      if (data.token) {
        setAuthToken(data.token);
      }
      activityTracker.markFreshLogin();
      setUser(data.user);
      connectSocket(data.token);
    }
    return data;
  };

  const syncUser = (nextUser) => {
    if (nextUser) {
      setUser(nextUser);
    }
  };

  const register = async (formData) => {
    const data = await authService.register(formData);
    if (data.success && data.user) {
      if (data.token) {
        setAuthToken(data.token);
      }
      activityTracker.markFreshLogin();
      setUser(data.user);
      connectSocket(data.token);
    }
    return data;
  };

  const logout = async () => {
    try {
      await activityTracker.endBeforeLogout();
      await authService.logout();
    } finally {
      clearSecureMediaCache();
      clearAuthToken();
      disconnectSocket();
      setUser(null);
    }
  };

  const updateProfile = async (updates) => {
    const data = await authService.updateProfile(updates);
    if (data.success && data.user) {
      setUser(data.user);
    }
    return data;
  };

  const value = {
    user,
    loading,
    isAuthenticated: !!user,
    login,
    loginWithGoogle,
    register,
    logout,
    updateProfile,
    syncUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth phải được sử dụng bên trong AuthProvider');
  }
  return context;
}

