'use client';

import { useEffect, useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

interface HealthPayload {
  service: string;
  status: string;
  database: string;
  timestamp: string;
}

export default function PosHomePage() {
  const [healthState, setHealthState] = useState<'checking' | 'connected' | 'error'>('checking');
  const [healthMessage, setHealthMessage] = useState('Checking API & PostgreSQL...');

  useEffect(() => {
    let active = true;
    apiFetch<HealthPayload>('/health')
      .then((res) => {
        if (!active) return;
        if (res.success && res.data?.database === 'connected') {
          setHealthState('connected');
          setHealthMessage(`Connected (${res.data.service})`);
        } else {
          setHealthState('error');
          setHealthMessage(res.error?.message ?? 'API/Database unavailable');
        }
      })
      .catch(() => {
        if (!active) return;
        setHealthState('error');
        setHealthMessage('Cannot reach backend API');
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-800/60 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <ScanBarcode className="h-7 w-7 shrink-0 text-brand-500" aria-hidden="true" />
            <div>
              <h1 className="text-lg font-bold sm:text-xl">POS Billing Terminal Shell</h1>
              <p className="text-xs text-slate-300 sm:text-sm">
                Isolated cashier route group (`(pos)`). Billing authentication, barcode lookup, GST,
                and thermal printing activate in Phases 2 and 5.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-xs font-semibold ${
              healthState === 'connected'
                ? 'bg-emerald-950 text-emerald-300 ring-1 ring-emerald-700'
                : healthState === 'error'
                  ? 'bg-rose-950 text-rose-300 ring-1 ring-rose-700'
                  : 'bg-slate-900 text-slate-300 ring-1 ring-slate-700'
            }`}
          >
            {healthMessage}
          </span>
        </div>
      </section>
    </div>
  );
}
