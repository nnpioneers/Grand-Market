'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AppLocale, PublicUserDto } from '@grand-market/shared';
import { apiFetch, type ApiEnvelope, type ApiFetchOptions } from './api-client';

interface AuthSessionPayload {
  accessToken: string;
  user: PublicUserDto;
}

interface AuthContextValue {
  user: PublicUserDto | null;
  accessToken: string | null;
  isHydrating: boolean;
  setUser: React.Dispatch<React.SetStateAction<PublicUserDto | null>>;
  registerCustomer: (input: {
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
    preferredLocale: AppLocale;
  }) => Promise<ApiEnvelope<AuthSessionPayload>>;
  loginCustomer: (input: {
    identifier: string;
    password: string;
  }) => Promise<ApiEnvelope<AuthSessionPayload>>;
  loginPos: (input: {
    identifier: string;
    password: string;
  }) => Promise<ApiEnvelope<AuthSessionPayload>>;
  loginAdmin: (input: {
    identifier: string;
    password: string;
  }) => Promise<ApiEnvelope<AuthSessionPayload>>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<string | null>;
  authFetch: <T>(
    path: string,
    options?: Omit<ApiFetchOptions, 'accessToken'>,
  ) => Promise<{ status: number; body: ApiEnvelope<T> }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUserDto | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const accessTokenRef = useRef<string | null>(null);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);

  const applySession = useCallback((payload: AuthSessionPayload | null) => {
    if (!payload) {
      accessTokenRef.current = null;
      setAccessToken(null);
      setUser(null);
      return;
    }
    accessTokenRef.current = payload.accessToken;
    setAccessToken(payload.accessToken);
    setUser(payload.user);
  }, []);

  const refreshSession = useCallback(async (): Promise<string | null> => {
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }

    const promise = (async () => {
      try {
        const { status, body } = await apiFetch<AuthSessionPayload>('/auth/refresh', {
          method: 'POST',
          includeCsrf: true,
        });
        if (status === 200 && body.success && body.data) {
          applySession(body.data);
          return body.data.accessToken;
        }
        applySession(null);
        return null;
      } catch {
        applySession(null);
        return null;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    refreshPromiseRef.current = promise;
    return promise;
  }, [applySession]);

  useEffect(() => {
    let mounted = true;
    refreshSession().finally(() => {
      if (mounted) {
        setIsHydrating(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [refreshSession]);

  const performAuthPost = useCallback(
    async (endpoint: string, payload: unknown): Promise<ApiEnvelope<AuthSessionPayload>> => {
      const { body } = await apiFetch<AuthSessionPayload>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (body.success && body.data) {
        applySession(body.data);
      }
      return body;
    },
    [applySession],
  );

  const registerCustomer = useCallback(
    (input: {
      fullName: string;
      email?: string;
      phone?: string;
      password: string;
      preferredLocale: AppLocale;
    }) => performAuthPost('/auth/register', input),
    [performAuthPost],
  );

  const loginCustomer = useCallback(
    (input: { identifier: string; password: string }) => performAuthPost('/auth/login', input),
    [performAuthPost],
  );

  const loginPos = useCallback(
    (input: { identifier: string; password: string }) => performAuthPost('/auth/pos/login', input),
    [performAuthPost],
  );

  const loginAdmin = useCallback(
    (input: { identifier: string; password: string }) =>
      performAuthPost('/auth/admin/login', input),
    [performAuthPost],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        includeCsrf: true,
      });
    } finally {
      applySession(null);
    }
  }, [applySession]);

  const authFetch = useCallback(
    async <T,>(
      path: string,
      options: Omit<ApiFetchOptions, 'accessToken'> = {},
    ): Promise<{ status: number; body: ApiEnvelope<T> }> => {
      const token = accessTokenRef.current;
      const first = await apiFetch<T>(path, { ...options, accessToken: token });
      if (first.status !== 401) {
        return first;
      }

      const nextToken = await refreshSession();
      if (!nextToken) {
        return first;
      }

      return apiFetch<T>(path, { ...options, accessToken: nextToken });
    },
    [refreshSession],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isHydrating,
        setUser,
        registerCustomer,
        loginCustomer,
        loginPos,
        loginAdmin,
        logout,
        refreshSession,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

