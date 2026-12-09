import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Loader2, RotateCcw, Search } from 'lucide-react';
import { FINE_RATE_PER_DAY, supabase } from '../lib/supabase';
import {
  addDaysIsoDate,
  formatCurrency,
  formatDate,
  getErrorMessage,
  getLoanTimingStatus,
  getOverdueDays,
} from '../lib/format';
import { Modal } from './Modal';
import { useToast } from './Toast';
import type { Book, Loan, Member } from '../types/database';

interface CirculationViewProps {
  books: Book[];
  members: Member[];
  loans: Loan[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function CirculationView({
  books,
  members,
  loans,
  loading,
  onRefresh,
}: CirculationViewProps) {
  const { showToast } = useToast();

  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedBookId, setSelectedBookId] = useState('');
  const [dueDate, setDueDate] = useState(() => addDaysIsoDate(14));
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);

  const [loanSearch, setLoanSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [returningLoan, setReturningLoan] = useState<Loan | null>(null);
  const [returning, setReturning] = useState(false);

  const activeLoans = useMemo(
    () =>
      loans
        .filter((l) => !l.returned_at)
        .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime()),
    [loans]
  );

  const activeCountByMember = useMemo(() => {
    const map = new Map<string, number>();
    for (const loan of activeLoans) {
      map.set(loan.member_id, (map.get(loan.member_id) ?? 0) + 1);
    }
    return map;
  }, [activeLoans]);

  const availableBooks = useMemo(
    () => books.filter((b) => b.available_copies > 0),
    [books]
  );

  const filteredActiveLoans = useMemo(() => {
    const q = loanSearch.trim().toLowerCase();
    return activeLoans.filter((loan) => {
      const overdue = getOverdueDays(loan.due_date) > 0;
      if (overdueOnly && !overdue) return false;
      if (!q) return true;
      return (
        (loan.book?.title ?? '').toLowerCase().includes(q) ||
        (loan.book?.isbn ?? '').toLowerCase().includes(q) ||
        (loan.member?.full_name ?? '').toLowerCase().includes(q) ||
        (loan.member?.member_code ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeLoans, loanSearch, overdueOnly]);

  const handleIssueBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssueError(null);
    if (!supabase) return;

    if (!selectedMemberId) {
      setIssueError('Please select a member.');
      return;
    }
    if (!selectedBookId) {
      setIssueError('Please select an available book.');
      return;
    }
    if (!dueDate) {
      setIssueError('Please choose a due date.');
      return;
    }

    const member = members.find((m) => m.id === selectedMemberId);
    const activeForMember = activeCountByMember.get(selectedMemberId) ?? 0;
    if (member && activeForMember >= member.max_books_allowed) {
      setIssueError(
        `${member.full_name} has reached the limit of ${member.max_books_allowed} active books.`
      );
      return;
    }

    const book = books.find((b) => b.id === selectedBookId);
    if (book && book.available_copies <= 0) {
      setIssueError(`"${book.title}" has no copies available.`);
      return;
    }

    setIssuing(true);
    try {
      const { error } = await supabase.rpc('issue_book', {
        p_book_id: selectedBookId,
        p_member_id: selectedMemberId,
        p_due_date: dueDate,
      });

      if (error) {
        setIssueError(error.message);
        return;
      }

      showToast(
        'success',
        'Book issued',
        `"${book?.title ?? 'Book'}" issued to ${member?.full_name ?? 'member'} (due ${formatDate(dueDate)}).`
      );
      setSelectedBookId('');
      setDueDate(addDaysIsoDate(14));
      await onRefresh();
    } catch (err) {
      setIssueError(getErrorMessage(err, 'Failed to issue book.'));
    } finally {
      setIssuing(false);
    }
  };

  const handleConfirmReturn = async () => {
    if (!returningLoan || !supabase) return;
    setReturning(true);
    try {
      const { data, error } = await supabase.rpc('return_book', {
        p_loan_id: returningLoan.id,
        p_fine_per_day: FINE_RATE_PER_DAY,
      });

      if (error) {
        showToast('error', 'Return failed', error.message);
        return;
      }

      const result = data as { overdue_days?: number; fine_amount?: number } | null;
      const fineAmt = Number(result?.fine_amount ?? 0);
      const overdueDays = Number(result?.overdue_days ?? 0);

      if (fineAmt > 0) {
        showToast(
          'info',
          'Book returned with late fine',
          `${overdueDays} overdue ${overdueDays === 1 ? 'day' : 'days'} · Fine recorded: ${formatCurrency(fineAmt)}.`
        );
      } else {
        showToast(
          'success',
          'Book returned',
          `"${returningLoan.book?.title ?? 'Book'}" is back in inventory.`
        );
      }

      setReturningLoan(null);
      await onRefresh();
    } catch (err) {
      showToast('error', 'Return failed', getErrorMessage(err));
    } finally {
      setReturning(false);
    }
  };

  const modalOverdueDays = returningLoan ? getOverdueDays(returningLoan.due_date) : 0;
  const modalFineAmount = modalOverdueDays * FINE_RATE_PER_DAY;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left: Issue Book Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-4 xl:self-start">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-4">
          <ArrowLeftRight className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">Issue Book</h2>
            <p className="text-xs text-slate-500">Default lending period is 14 days</p>
          </div>
        </div>

        <form onSubmit={handleIssueBook} className="mt-4 space-y-4">
          {issueError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {issueError}
            </div>
          ) : null}

          <div>
            <label htmlFor="issue-member" className="block text-xs font-medium text-slate-700">
              Select member
            </label>
            <select
              id="issue-member"
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              required
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            >
              <option value="">Choose a member...</option>
              {members.map((m) => {
                const count = activeCountByMember.get(m.id) ?? 0;
                const full = count >= m.max_books_allowed;
                return (
                  <option key={m.id} value={m.id} disabled={full}>
                    {m.member_code} · {m.full_name} ({count}/{m.max_books_allowed})
                    {full ? ' — Limit Reached' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label htmlFor="issue-book" className="block text-xs font-medium text-slate-700">
              Select available book
            </label>
            <select
              id="issue-book"
              value={selectedBookId}
              onChange={(e) => setSelectedBookId(e.target.value)}
              required
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            >
              <option value="">Choose an available book...</option>
              {availableBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} — {b.author} ({b.available_copies} avail.)
                </option>
              ))}
            </select>
            {availableBooks.length === 0 && !loading ? (
              <p className="mt-1.5 text-xs text-amber-700">
                No copies currently available to issue.
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="issue-due" className="block text-xs font-medium text-slate-700">
              Due date
            </label>
            <input
              id="issue-due"
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={issuing || loading || availableBooks.length === 0 || members.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {issuing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>Issue Book</span>
          </button>
        </form>
      </section>

      {/* Right: Return Desk (Active Loans) */}
      <section className="rounded-xl border border-slate-200 bg-white xl:col-span-8">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Active Issued Books ({activeLoans.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Late returns automatically assess ₹{FINE_RATE_PER_DAY}/day fine
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={loanSearch}
                onChange={(e) => setLoanSearch(e.target.value)}
                placeholder="Search active loans..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setOverdueOnly((prev) => !prev)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                overdueOnly
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Overdue Only
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="my-2 h-14 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : filteredActiveLoans.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {activeLoans.length === 0 ? 'No active issued books' : 'No matching active loans'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {activeLoans.length === 0
                ? 'Issue a book from the left panel to begin tracking returns.'
                : 'Try adjusting your search or filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredActiveLoans.map((loan) => {
              const timing = getLoanTimingStatus(loan.due_date, loan.returned_at);
              const accruedFine = timing.overdueDays * FINE_RATE_PER_DAY;
              return (
                <div
                  key={loan.id}
                  className="flex flex-col justify-between gap-3 px-5 py-4 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {loan.book?.title || 'Untitled Book'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {loan.member?.full_name || 'Member'}
                      {loan.member?.member_code ? ` · ${loan.member.member_code}` : ''}
                      {' · '}
                      Issued {formatDate(loan.issued_at)}
                      {' · '}
                      Due {formatDate(loan.due_date)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p
                        className={`text-xs font-semibold whitespace-nowrap ${
                          timing.tone === 'overdue'
                            ? 'text-red-700'
                            : timing.tone === 'due-soon'
                              ? 'text-amber-700'
                              : 'text-blue-700'
                        }`}
                      >
                        {timing.label}
                      </p>
                      {accruedFine > 0 ? (
                        <p className="mt-0.5 font-mono text-xs text-red-700 tabular-nums">
                          Est. fine {formatCurrency(accruedFine)}
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => setReturningLoan(loan)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-blue-600 hover:bg-blue-50 hover:text-blue-800 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Return Book</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirm Return Modal */}
      <Modal
        open={Boolean(returningLoan)}
        onClose={() => setReturningLoan(null)}
        title="Confirm Book Return"
        maxWidthClass="max-w-md"
      >
        {returningLoan ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              <p className="text-sm font-semibold text-slate-900">
                {returningLoan.book?.title || 'Book'}
              </p>
              <p className="mt-1 text-slate-600">
                Borrower: {returningLoan.member?.full_name} ({returningLoan.member?.member_code})
              </p>
              <p className="mt-0.5 font-mono text-slate-600">
                Due Date: {formatDate(returningLoan.due_date)}
              </p>
            </div>

            {modalOverdueDays > 0 ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900">
                <p className="font-semibold">
                  Overdue by {modalOverdueDays} {modalOverdueDays === 1 ? 'day' : 'days'}
                </p>
                <p className="mt-1">
                  Returning this book will automatically create an unpaid fine of{' '}
                  <span className="font-mono font-bold tabular-nums">
                    {formatCurrency(modalFineAmount)}
                  </span>{' '}
                  (₹{FINE_RATE_PER_DAY}/day).
                </p>
              </div>
            ) : (
              <p className="text-xs text-emerald-700 font-medium">
                Returned on time. No late fine will be charged.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReturningLoan(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={returning}
                onClick={handleConfirmReturn}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {returning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>Confirm Return</span>
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
