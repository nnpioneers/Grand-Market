'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PublicUserDto } from '@grand-market/shared';
import { UserPlus } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

export default function AdminEmployeesPage() {
  const router = useRouter();
  const { user, isHydrating, authFetch } = useAuth();

  const [employees, setEmployees] = useState<PublicUserDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'BILLING_STAFF' | 'ADMIN'>('BILLING_STAFF');
  const [employeeCode, setEmployeeCode] = useState('');
  const [designation, setDesignation] = useState('Cashier');
  const [assignedCounter, setAssignedCounter] = useState('Counter 1');

  const loadEmployees = useCallback(async () => {
    const { status, body } = await authFetch<{ employees: PublicUserDto[] }>('/admin/employees');
    if (status === 401 || status === 403) {
      router.replace('/admin/login');
      return;
    }
    if (body.success && body.data) {
      setEmployees(body.data.employees);
    }
  }, [authFetch, router]);

  useEffect(() => {
    if (isHydrating) return;
    if (!user || user.role !== 'ADMIN') {
      router.replace('/admin/login');
      return;
    }
    loadEmployees().finally(() => setLoading(false));
  }, [isHydrating, user, router, loadEmployees]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const { body } = await authFetch<{ employee: PublicUserDto }>('/admin/employees', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          password,
          role,
          employeeCode,
          designation,
          assignedCounter: assignedCounter.trim() || undefined,
        }),
      });

      if (!body.success) {
        const firstDetail =
          Array.isArray(body.error?.details) && body.error.details[0]?.message
            ? String(body.error.details[0].message)
            : null;
        setError(firstDetail ?? body.error?.message ?? 'Failed to create staff member');
        return;
      }

      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setEmployeeCode('');
      await loadEmployees();
    } catch {
      setError('Cannot connect to server');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (emp: PublicUserDto) => {
    setError(null);
    const { body } = await authFetch<{ employee: PublicUserDto }>(
      `/admin/employees/${emp.id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !emp.isActive }),
      },
    );

    if (!body.success) {
      setError(body.error?.message ?? 'Unable to update staff status');
      return;
    }
    await loadEmployees();
  };

  if (isHydrating || loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Loading staff directory...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Staff &amp; Admin Accounts</h1>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">
          Create and manage `BILLING_STAFF` and `ADMIN` accounts. Deactivating an account revokes
          active sessions immediately.
        </p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-brand-800" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">Add Staff Member</h2>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 sm:text-sm"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Mobile Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'BILLING_STAFF' | 'ADMIN')}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="BILLING_STAFF">BILLING_STAFF (POS Cashier)</option>
              <option value="ADMIN">ADMIN (Store Administrator)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Employee Code</label>
            <input
              type="text"
              required
              placeholder="e.g. POS-01"
              value={employeeCode}
              onChange={(e) => setEmployeeCode(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Designation</label>
            <input
              type="text"
              required
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">Assigned Counter</label>
            <input
              type="text"
              value={assignedCounter}
              onChange={(e) => setAssignedCounter(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-xl bg-brand-900 px-4 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create Staff Account'}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        {employees.map((emp) => (
          <div
            key={emp.id}
            className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-slate-900">{emp.fullName}</p>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {emp.role}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    emp.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {emp.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <p className="truncate text-xs text-slate-600">
                {emp.employeeProfile?.employeeCode ?? '-'} •{' '}
                {emp.employeeProfile?.designation ?? '-'}
                {emp.employeeProfile?.assignedCounter
                  ? ` (${emp.employeeProfile.assignedCounter})`
                  : ''}
              </p>
              <p className="truncate text-xs text-slate-500">
                {[emp.email, emp.phone].filter(Boolean).join(' • ')}
              </p>
            </div>

            {emp.id !== user?.id && (
              <button
                type="button"
                onClick={() => void handleToggleStatus(emp)}
                className={`min-h-[44px] shrink-0 rounded-xl border px-4 text-xs font-semibold ${
                  emp.isActive
                    ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                    : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                }`}
              >
                {emp.isActive ? 'Deactivate' : 'Activate'}
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
