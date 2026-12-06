'use client';

import { useEffect, useState } from 'react';
import { Database } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

interface HealthPayload {
  service: string;
  status: string;
  database: string;
  timestamp: string;
}

export default function AdminDashboardPage() {
  const [status, setStatus] = useState<'checking' | 'connected' | 'error'>('checking');
  const [detail, setDetail] = useState('Verifying backend & PostgreSQL connectivity...');

  useEffect(() => {
    let active = true;
    apiFetch<HealthPayload>('/health')
      .then((res) => {
        if (!active) return;
        if (res.success && res.data?.database === 'connected') {
          setStatus('connected');
          setDetail(`PostgreSQL connected via ${res.data.service}`);
        } else {
          setStatus('error');
          setDetail(res.error?.message ?? 'Database unavailable');
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus('error');
        setDetail('Backend API not reachable');
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Admin Management Portal Shell
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Isolated `(admin)` route group. Role-protected authentication, bilingual catalog, batch
          inventory, and P&amp;L analytics are implemented across Phases 2–6.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
          <Database className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
          <span className="font-semibold text-slate-800">System Health:</span>
          <span
            className={
              status === 'connected'
                ? 'font-semibold text-emerald-700'
                : status === 'error'
                  ? 'font-semibold text-rose-700'
                  : 'text-slate-600'
            }
          >
            {detail}
          </span>
        </div>
      </div>
    </div>
  );
}
