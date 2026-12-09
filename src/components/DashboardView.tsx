import React, { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { FINE_RATE_PER_DAY } from '../lib/supabase';
import { formatCurrency, formatDate, getOverdueDays } from '../lib/format';
import type { AppPage, Book, Fine, Loan } from '../types/database';

interface DashboardViewProps {
  books: Book[];
  loans: Loan[];
  fines: Fine[];
  loading: boolean;
  onNavigate: (page: AppPage) => void;
}

export function DashboardView({
  books,
  loans,
  fines,
  loading,
  onNavigate,
}: DashboardViewProps) {

  const stats = useMemo(() => {
    const totalTitles = books.length;
    const totalCopies = books.reduce((sum, b) => sum + b.total_copies, 0);
    const availableCopies = books.reduce((sum, b) => sum + b.available_copies, 0);
    const activeLoans = loans.filter((l) => !l.returned_at);
    const overdueLoans = activeLoans.filter((l) => getOverdueDays(l.due_date) > 0);
    const pendingFinesTotal = fines
      .filter((f) => !f.paid)
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);
    const pendingFinesCount = fines.filter((f) => !f.paid).length;

    return {
      totalTitles,
      totalCopies,
      availableCopies,
      activeIssuedCount: activeLoans.length,
      overdueLoans,
      pendingFinesTotal,
      pendingFinesCount,
    };
  }, [books, loans, fines]);

  const recentIssued = useMemo(() => {
    return [...loans]
      .sort((a, b) => new Date(b.issued_at).getTime() - new Date(a.issued_at).getTime())
      .slice(0, 6);
  }, [loans]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white p-6" />
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white p-6" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 5 Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Books</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.totalCopies}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.totalTitles} {stats.totalTitles === 1 ? 'title' : 'titles'} in catalog
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Available Copies</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.availableCopies}
          </p>
          <p className="mt-1 text-xs text-slate-500">Ready on shelves</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Active Issued Books</p>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {stats.activeIssuedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Currently checked out</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Overdue Books</p>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              stats.overdueLoans.length > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {stats.overdueLoans.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Past due date</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:col-span-2 lg:col-span-1">
          <p className="text-xs font-medium text-slate-500">Pending Fines</p>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              stats.pendingFinesTotal > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {formatCurrency(stats.pendingFinesTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.pendingFinesCount} unpaid {stats.pendingFinesCount === 1 ? 'record' : 'records'}
          </p>
        </div>
      </div>

      {/* Recently Issued & Overdue Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recently Issued Books */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Recently Issued Books</h2>
              <p className="mt-0.5 text-xs text-slate-500">Latest circulation activity</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('circulation')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              <span>Issue / Return</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentIssued.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">No loans recorded yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Issue a book from the circulation desk to see activity here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentIssued.map((loan) => {
                const overdueDays = !loan.returned_at ? getOverdueDays(loan.due_date) : 0;
                const statusText = loan.returned_at
                  ? 'Returned'
                  : overdueDays > 0
                    ? `Overdue (${overdueDays}d)`
                    : 'Issued';
                const statusColor = loan.returned_at
                  ? 'text-emerald-700'
                  : overdueDays > 0
                    ? 'text-red-700'
                    : 'text-blue-700';

                return (
                  <div
                    key={loan.id}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {loan.book?.title || 'Untitled Book'}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {loan.member?.full_name || 'Member'}
                        {loan.member?.member_code ? ` · ${loan.member.member_code}` : ''}
                        {' · '}
                        Due {formatDate(loan.due_date)}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold whitespace-nowrap ${statusColor}`}>
                      {statusText}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Overdue Alerts */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Overdue Alerts</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Accruing ₹{FINE_RATE_PER_DAY} per overdue day
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fines')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              <span>Fines Tracker</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {stats.overdueLoans.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">No overdue books</p>
              <p className="mt-1 text-xs text-slate-500">
                All active loans are currently within their return window.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {stats.overdueLoans.slice(0, 6).map((loan) => {
                const overdueDays = getOverdueDays(loan.due_date);
                const estFine = overdueDays * FINE_RATE_PER_DAY;
                return (
                  <div
                    key={loan.id}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {loan.book?.title || 'Untitled Book'}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {loan.member?.full_name || 'Member'}
                        {' · '}
                        Due {formatDate(loan.due_date)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold text-red-700 tabular-nums">
                        {overdueDays} {overdueDays === 1 ? 'day' : 'days'} late
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                        Est. {formatCurrency(estFine)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
