'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PosResumeHeldBillResponseDto, PosStaffSessionDto } from '@grand-market/shared';
import { useAuth } from './auth-context';
import { canAccessPosRole } from './pos-helpers';

interface PosSessionContextValue {
  staff: PosStaffSessionDto | null;
  loading: boolean;
  unauthorized: boolean;
  error: string | null;
  refreshSession: () => Promise<void>;
  pendingResumedBill: PosResumeHeldBillResponseDto | null;
  setPendingResumedBill: (resumed: PosResumeHeldBillResponseDto | null) => void;
  clearPendingResumedBill: () => void;
}

const PosSessionContext = createContext<PosSessionContextValue | null>(null);

export function PosSessionProvider({ children }: { children: React.ReactNode }) {
  const { user, isHydrating, authFetch } = useAuth();
  const [staff, setStaff] = useState<PosStaffSessionDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingResumedBill, setPendingResumedBill] = useState<PosResumeHeldBillResponseDto | null>(
    null,
  );

  const isStaffRole = !isHydrating && canAccessPosRole(user?.role);

  const refreshSession = useCallback(async () => {
    if (isHydrating) return;

    if (!user) {
      setStaff(null);
      setUnauthorized(false);
      setError(null);
      setLoading(false);
      return;
    }

    if (!canAccessPosRole(user.role)) {
      setStaff(null);
      setUnauthorized(true);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setUnauthorized(false);
    setError(null);
    try {
      const { status, body } = await authFetch<{ staff: PosStaffSessionDto }>('/pos/session');
      if (status === 401 || status === 403) {
        setStaff(null);
        setUnauthorized(true);
        return;
      }
      if (!body.success || !body.data?.staff) {
        setError(body.error?.message ?? 'Failed to verify POS staff session');
        return;
      }
      setStaff(body.data.staff);
    } catch {
      setError('Cannot reach POS session service');
    } finally {
      setLoading(false);
    }
  }, [isHydrating, user, authFetch]);

  useEffect(() => {
    if (isHydrating) return;
    void refreshSession();
  }, [isHydrating, isStaffRole, refreshSession]);

  const clearPendingResumedBill = useCallback(() => {
    setPendingResumedBill(null);
  }, []);

  return (
    <PosSessionContext.Provider
      value={{
        staff,
        loading: isHydrating || loading,
        unauthorized,
        error,
        refreshSession,
        pendingResumedBill,
        setPendingResumedBill,
        clearPendingResumedBill,
      }}
    >
      {children}
    </PosSessionContext.Provider>
  );
}

export function usePosSession() {
  const ctx = useContext(PosSessionContext);
  if (!ctx) {
    throw new Error('usePosSession must be used within PosSessionProvider');
  }
  return ctx;
}
