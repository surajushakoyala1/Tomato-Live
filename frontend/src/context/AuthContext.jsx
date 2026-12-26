import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authService } from '../services/authService';
import { setUnauthorizedHandler } from '../services/api';
import { clearStoredToken, getStoredToken, setStoredToken } from '../utils/storage';
import { AuthContext } from './authContextInstance';

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [isLoading, setIsLoading] = useState(() => Boolean(getStoredToken()));

  const logout = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
      queryClient.clear();
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  // Restore active session from /api/auth/me when a token exists in sessionStorage.
  useEffect(() => {
    let active = true;
    const existing = getStoredToken();

    if (!existing) {
      setIsLoading(false);
      return undefined;
    }

    authService
      .me()
      .then((profile) => {
        if (active) {
          setUser(profile);
          setToken(existing);
        }
      })
      .catch(() => {
        if (active) {
          clearStoredToken();
          setToken(null);
          setUser(null);
          queryClient.clear();
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [queryClient]);

  const login = useCallback(async (credentials) => {
    const result = await authService.login(credentials);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    return result.user;
  }, []);

  const register = useCallback(async (payload) => {
    const result = await authService.register(payload);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    return result.user;
  }, []);

  const refreshProfile = useCallback(async () => {
    const profile = await authService.me();
    setUser(profile);
    return profile;
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(user && token),
      isLoading,
      login,
      register,
      logout,
      refreshProfile,
    }),
    [user, token, isLoading, login, register, logout, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
