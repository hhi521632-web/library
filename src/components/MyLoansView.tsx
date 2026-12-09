import React, { useMemo } from 'react';
import { FINE_RATE_PER_DAY } from '../lib/supabase';
import { formatCurrency, formatDate, getLoanTimingStatus } from '../lib/format';
import type { Fine, Loan, Member } from '../types/database';

interface MyLoansViewProps {
  member: Member | null;
  loans: Loan[];
  fines: Fine[];
  loading: boolean;
}

export function MyLoansView({ member, loans, fines, loading }: MyLoansViewProps) {
  const { activeLoans, pastLoans } = useMemo(() => {
    const sorted = [...loans].sort(
      (a, b) => new Date(b.issued_at).getTime() - new Date(a.issued_at).getTime()
    );
    return {
      activeLoans: sorted.filter((l) => !l.returned_at),
      pastLoans: sorted.filter((l) => Boolean(l.returned_at)),
    };
  }, [loans]);

  const unpaidFinesTotal = useMemo(
    () =>
      fines
        .filter((f) => !f.paid)
        .reduce((sum, f) => sum + Number(f.amount || 0), 0),
    [fines]
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Member Account Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Member Code</p>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900">
            {member?.member_code || '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {member ? `Limit ${member.max_books_allowed} books` : 'Profile linked'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Currently Borrowed</p>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {activeLoans.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {member
              ? `${Math.max(0, member.max_books_allowed - activeLoans.length)} slots remaining`
              : 'Active loans'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Unpaid Fines</p>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              unpaidFinesTotal > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(unpaidFinesTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {unpaidFinesTotal > 0 ? 'Pay at the library desk' : 'All clear'}
          </p>
        </div>
      </div>

      {/* Currently Borrowed Books */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            Currently Borrowed Books ({activeLoans.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Return books by the due date to avoid ₹{FINE_RATE_PER_DAY}/day late fines
          </p>
        </div>

        {activeLoans.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">No books currently borrowed</p>
            <p className="mt-1 text-xs text-slate-500">
              Browse the Book Catalog to check availability at your library.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activeLoans.map((loan) => {
              const timing = getLoanTimingStatus(loan.due_date, loan.returned_at);
              const accrued = timing.overdueDays * FINE_RATE_PER_DAY;
              return (
                <div
                  key={loan.id}
                  className="flex flex-col justify-between gap-2 px-5 py-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {loan.book?.title || 'Book'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {loan.book?.author ? `${loan.book.author} · ` : ''}
                      Issued {formatDate(loan.issued_at)} · Due {formatDate(loan.due_date)}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p
                      className={`text-xs font-semibold ${
                        timing.tone === 'overdue'
                          ? 'text-red-700'
                          : timing.tone === 'due-soon'
                            ? 'text-amber-700'
                            : 'text-blue-700'
                      }`}
                    >
                      {timing.label}
                    </p>
                    {accrued > 0 ? (
                      <p className="mt-0.5 font-mono text-xs text-red-700 tabular-nums">
                        Accrued fine: {formatCurrency(accrued)}
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Fines & Past Returned Books */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-bold text-slate-900">My Fines ({fines.length})</h2>
          </div>
          {fines.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">No fines on record</p>
              <p className="mt-1 text-xs text-slate-500">You have zero pending or past fines.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {fines.map((fine) => (
                <div key={fine.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {fine.loan?.book?.title || 'Late Return Fine'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Due {formatDate(fine.loan?.due_date)} · Recorded {formatDate(fine.created_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatCurrency(Number(fine.amount))}
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        fine.paid ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {fine.paid ? 'Paid' : 'Unpaid'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-bold text-slate-900">
              Loan History ({pastLoans.length})
            </h2>
          </div>
          {pastLoans.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">No returned books yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Completed book returns will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pastLoans.map((loan) => (
                <div key={loan.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {loan.book?.title || 'Book'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Issued {formatDate(loan.issued_at)} · Returned {formatDate(loan.returned_at)}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-emerald-700">Returned</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
