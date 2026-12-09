import React, { useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { FINE_RATE_PER_DAY, supabase } from '../lib/supabase';
import { formatCurrency, formatDate, getErrorMessage, getOverdueDays } from '../lib/format';
import { useToast } from './Toast';
import type { AppPage, Fine, Loan } from '../types/database';

interface FinesViewProps {
  libraryId: string;
  fines: Fine[];
  loans: Loan[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNavigate: (page: AppPage) => void;
}

type FinesFilter = 'unpaid' | 'paid' | 'all' | 'overdue-active';

export function FinesView({
  libraryId,
  fines,
  loans,
  loading,
  onRefresh,
  onNavigate,
}: FinesViewProps) {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<FinesFilter>('unpaid');
  const [payingId, setPayingId] = useState<string | null>(null);

  const overdueActiveLoans = useMemo(() => {
    return loans
      .filter((l) => !l.returned_at && getOverdueDays(l.due_date) > 0)
      .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  }, [loans]);

  const summary = useMemo(() => {
    const unpaid = fines.filter((f) => !f.paid);
    const paid = fines.filter((f) => f.paid);
    const unpaidTotal = unpaid.reduce((sum, f) => sum + Number(f.amount || 0), 0);
    const paidTotal = paid.reduce((sum, f) => sum + Number(f.amount || 0), 0);
    const accruingTotal = overdueActiveLoans.reduce(
      (sum, l) => sum + getOverdueDays(l.due_date) * FINE_RATE_PER_DAY,
      0
    );
    return {
      unpaidCount: unpaid.length,
      unpaidTotal,
      paidTotal,
      overdueActiveCount: overdueActiveLoans.length,
      accruingTotal,
    };
  }, [fines, overdueActiveLoans]);

  const displayedFines = useMemo(() => {
    if (filter === 'unpaid') return fines.filter((f) => !f.paid);
    if (filter === 'paid') return fines.filter((f) => f.paid);
    return fines;
  }, [fines, filter]);

  const handleMarkPaid = async (fine: Fine) => {
    if (!supabase) return;
    setPayingId(fine.id);
    try {
      const paidAt = new Date().toISOString();
      const { error } = await supabase
        .from('fines')
        .update({ paid: true, paid_at: paidAt })
        .eq('id', fine.id)
        .eq('library_id', libraryId);

      if (error) {
        showToast('error', 'Update failed', error.message);
        return;
      }

      showToast(
        'success',
        'Fine marked as paid',
        `${formatCurrency(Number(fine.amount))} collected from ${fine.member?.full_name ?? 'member'}.`
      );
      await onRefresh();
    } catch (err) {
      showToast('error', 'Update failed', getErrorMessage(err));
    } finally {
      setPayingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Unpaid Fines</p>
          <p className="mt-2 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {formatCurrency(summary.unpaidTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.unpaidCount} pending {summary.unpaidCount === 1 ? 'record' : 'records'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Collected Fines</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {formatCurrency(summary.paidTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Settled payments</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Unreturned Overdue Accrual</p>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {formatCurrency(summary.accruingTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Across {summary.overdueActiveCount} overdue{' '}
            {summary.overdueActiveCount === 1 ? 'loan' : 'loans'}
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setFilter('unpaid')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === 'unpaid'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Unpaid ({summary.unpaidCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('paid')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === 'paid'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Paid
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Fines ({fines.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('overdue-active')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === 'overdue-active'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Overdue Loans ({summary.overdueActiveCount})
          </button>
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="my-2 h-14 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : filter === 'overdue-active' ? (
          overdueActiveLoans.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-slate-800">No active overdue loans</p>
              <p className="mt-1 text-xs text-slate-500">
                All currently borrowed books are within their due dates.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {overdueActiveLoans.map((loan) => {
                const days = getOverdueDays(loan.due_date);
                const estFine = days * FINE_RATE_PER_DAY;
                return (
                  <div
                    key={loan.id}
                    className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {loan.book?.title || 'Book'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {loan.member?.full_name} ({loan.member?.member_code}) · Due{' '}
                        {formatDate(loan.due_date)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-4 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className="text-xs font-semibold text-red-700 tabular-nums">
                          {days} {days === 1 ? 'day' : 'days'} overdue
                        </p>
                        <p className="font-mono text-xs text-slate-700 tabular-nums">
                          Est. {formatCurrency(estFine)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('circulation')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        Process Return
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : displayedFines.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">No fines in this view</p>
            <p className="mt-1 text-xs text-slate-500">
              Late return fines are automatically generated when overdue books are returned.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Member</th>
                  <th className="px-4 py-3">Book & Due Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedFines.map((fine) => (
                  <tr key={fine.id} className="transition-colors hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">
                        {fine.member?.full_name || 'Member'}
                      </p>
                      <p className="font-mono text-xs text-slate-500">
                        {fine.member?.member_code || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-xs font-semibold text-slate-800">
                        {fine.loan?.book?.title || 'Book Loan'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Due {formatDate(fine.loan?.due_date)} · Returned{' '}
                        {formatDate(fine.loan?.returned_at)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatCurrency(Number(fine.amount))}
                    </td>
                    <td className="px-4 py-3.5">
                      {fine.paid ? (
                        <span className="text-xs font-semibold text-emerald-700">
                          Paid · {formatDate(fine.paid_at)}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-red-700">Unpaid</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {!fine.paid ? (
                        <button
                          type="button"
                          disabled={payingId === fine.id}
                          onClick={() => handleMarkPaid(fine)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {payingId === fine.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Mark as Paid</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
