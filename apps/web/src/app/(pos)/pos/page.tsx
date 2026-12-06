'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, ScanBarcode } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

interface PosStaffSession {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: string;
  employeeProfile: {
    employeeCode: string;
    designation: string;
    assignedCounter: string | null;
  } | null;
}

export default function PosHomePage() {
  const router = useRouter();
  const { user, isHydrating, authFetch } = useAuth();
  const [staff, setStaff] = useState<PosStaffSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isHydrating) return;
    if (!user || (user.role !== 'BILLING_STAFF' && user.role !== 'ADMIN')) {
      router.replace('/pos/login');
      return;
    }

    let active = true;
    authFetch<{ staff: PosStaffSession }>('/pos/session')
      .then(({ status, body }) => {
        if (!active) return;
        if (status === 401 || status === 403 || !body.success || !body.data) {
          router.replace('/pos/login');
          return;
        }
        setStaff(body.data.staff);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isHydrating, user, authFetch, router]);

  if (isHydrating || loading || !staff) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-800/60 p-6 text-sm text-slate-300">
        Verifying POS staff session...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-800/60 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <ScanBarcode className="h-7 w-7 shrink-0 text-brand-500" aria-hidden="true" />
            <div>
              <h1 className="text-lg font-bold sm:text-xl">POS Billing Terminal Ready</h1>
              <p className="text-xs text-slate-300 sm:text-sm">
                Authenticated as {staff.fullName} (
                {staff.employeeProfile?.employeeCode ?? staff.role})
                {staff.employeeProfile?.assignedCounter
                  ? ` — ${staff.employeeProfile.assignedCounter}`
                  : ''}
                .
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-950 px-3 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>RBAC Verified ({staff.role})</span>
          </span>
        </div>
      </section>
    </div>
  );
}
