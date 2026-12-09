import React, { useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatCurrency, formatDate, getErrorMessage, getLoanTimingStatus } from '../lib/format';
import { Modal } from './Modal';
import { useToast } from './Toast';
import type { Fine, Loan, Member } from '../types/database';

interface MembersViewProps {
  libraryId: string;
  members: Member[];
  loans: Loan[];
  fines: Fine[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

interface MemberFormState {
  member_code: string;
  full_name: string;
  email: string;
  phone: string;
  max_books_allowed: string;
}

function generateMemberCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `MEM-${num}`;
}

export function MembersView({
  libraryId,
  members,
  loans,
  fines,
  loading,
  onRefresh,
}: MembersViewProps) {
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [form, setForm] = useState<MemberFormState>({
    member_code: '',
    full_name: '',
    email: '',
    phone: '',
    max_books_allowed: '3',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [selectedMember, setSelectedMember] = useState<Member | null>(null);

  const activeLoansByMember = useMemo(() => {
    const map = new Map<string, Loan[]>();
    for (const loan of loans) {
      if (!loan.returned_at) {
        const list = map.get(loan.member_id) ?? [];
        list.push(loan);
        map.set(loan.member_id, list);
      }
    }
    return map;
  }, [loans]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.member_code.toLowerCase().includes(q) ||
        m.full_name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q)
    );
  }, [members, searchQuery]);

  const selectedMemberLoans = useMemo(() => {
    if (!selectedMember) return { active: [], history: [] };
    const memberLoans = loans
      .filter((l) => l.member_id === selectedMember.id)
      .sort((a, b) => new Date(b.issued_at).getTime() - new Date(a.issued_at).getTime());
    return {
      active: memberLoans.filter((l) => !l.returned_at),
      history: memberLoans.filter((l) => Boolean(l.returned_at)),
    };
  }, [selectedMember, loans]);

  const selectedMemberFines = useMemo(() => {
    if (!selectedMember) return [];
    return fines.filter((f) => f.member_id === selectedMember.id);
  }, [selectedMember, fines]);

  const openAddModal = () => {
    setEditingMember(null);
    setForm({
      member_code: generateMemberCode(),
      full_name: '',
      email: '',
      phone: '',
      max_books_allowed: '3',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (member: Member) => {
    setEditingMember(member);
    setForm({
      member_code: member.member_code,
      full_name: member.full_name,
      email: member.email,
      phone: member.phone,
      max_books_allowed: String(member.max_books_allowed),
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!supabase) return;

    const memberCode = form.member_code.trim();
    const fullName = form.full_name.trim();
    const email = form.email.trim().toLowerCase();
    const phone = form.phone.trim();
    const maxBooks = Number.parseInt(form.max_books_allowed, 10);

    if (!memberCode || !fullName || !email) {
      setFormError('Member code, full name, and email are required.');
      return;
    }
    if (!Number.isFinite(maxBooks) || maxBooks < 1 || maxBooks > 50) {
      setFormError('Max books allowed must be between 1 and 50.');
      return;
    }

    setSaving(true);
    try {
      if (editingMember) {
        const { error } = await supabase
          .from('members')
          .update({
            member_code: memberCode,
            full_name: fullName,
            email,
            phone,
            max_books_allowed: maxBooks,
          })
          .eq('id', editingMember.id)
          .eq('library_id', libraryId);

        if (error) {
          setFormError(error.message);
          return;
        }
        showToast('success', 'Member updated', `${fullName} (${memberCode}) saved.`);
      } else {
        const { error } = await supabase.from('members').insert({
          library_id: libraryId,
          member_code: memberCode,
          full_name: fullName,
          email,
          phone,
          max_books_allowed: maxBooks,
        });

        if (error) {
          setFormError(error.message);
          return;
        }
        showToast('success', 'Member added', `${fullName} (${memberCode}) registered.`);
      }

      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(getErrorMessage(err, 'Unable to save member.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Search & Add toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search members by code, name, email, or phone..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Add Member</span>
        </button>
      </div>

      {/* Members Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="my-2 h-14 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {members.length === 0 ? 'No library members yet' : 'No members match your search'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {members.length === 0
                ? 'Register members here or let students select your library when creating an account.'
                : 'Try searching with a different name, code, or email.'}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-5 py-3">Member Code</th>
                    <th className="px-4 py-3">Full Name</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3 text-right">Active / Max Books</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMembers.map((member) => {
                    const activeCount = (activeLoansByMember.get(member.id) ?? []).length;
                    const atLimit = activeCount >= member.max_books_allowed;

                    return (
                      <tr key={member.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-700">
                          {member.member_code}
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-slate-900">
                          {member.full_name}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-xs text-slate-700">{member.email}</p>
                          {member.phone ? (
                            <p className="mt-0.5 font-mono text-xs text-slate-500">
                              {member.phone}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          <span className={atLimit ? 'font-semibold text-amber-700' : 'text-slate-700'}>
                            {activeCount} / {member.max_books_allowed}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedMember(member)}
                              className="rounded-md px-2.5 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50"
                            >
                              Loan History
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(member)}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`Edit ${member.full_name}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-100 md:hidden">
              {filteredMembers.map((member) => {
                const activeCount = (activeLoansByMember.get(member.id) ?? []).length;
                return (
                  <div key={member.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{member.full_name}</p>
                        <p className="font-mono text-xs text-slate-500">{member.member_code}</p>
                      </div>
                      <span className="font-mono text-xs text-slate-700 tabular-nums">
                        {activeCount}/{member.max_books_allowed} books
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {member.email}
                      {member.phone ? ` · ${member.phone}` : ''}
                    </p>
                    <div className="flex items-center gap-4 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedMember(member)}
                        className="text-xs font-semibold text-blue-700"
                      >
                        View Loans
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(member)}
                        className="text-xs font-semibold text-slate-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Member Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingMember ? 'Edit Member' : 'Register New Member'}
        subtitle="Members can borrow books up to their configured limit."
      >
        <form onSubmit={handleSaveMember} className="space-y-4">
          {formError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {formError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Member code</label>
              <input
                type="text"
                required
                value={form.member_code}
                onChange={(e) => setForm((f) => ({ ...f, member_code: e.target.value }))}
                placeholder="MEM-1042"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Max books allowed
              </label>
              <input
                type="number"
                min={1}
                max={50}
                required
                value={form.max_books_allowed}
                onChange={(e) => setForm((f) => ({ ...f, max_books_allowed: e.target.value }))}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Full name</label>
            <input
              type="text"
              required
              value={form.full_name}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder="Rohan Kulkarni"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="rohan@example.com"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phone</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+91 98765 43210"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{editingMember ? 'Save Changes' : 'Add Member'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Member Loan & Borrowing History Modal */}
      <Modal
        open={Boolean(selectedMember)}
        onClose={() => setSelectedMember(null)}
        title={selectedMember ? selectedMember.full_name : 'Member Loans'}
        subtitle={
          selectedMember
            ? `${selectedMember.member_code} · ${selectedMember.email} · Limit ${selectedMember.max_books_allowed} books`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedMember ? (
          <div className="space-y-6">
            {/* Active Loans */}
            <div>
              <h3 className="text-xs font-semibold text-slate-500">
                Active Loans ({selectedMemberLoans.active.length})
              </h3>
              {selectedMemberLoans.active.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No active borrowed books.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedMemberLoans.active.map((loan) => {
                    const timing = getLoanTimingStatus(loan.due_date, loan.returned_at);
                    return (
                      <div key={loan.id} className="flex items-center justify-between gap-4 p-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {loan.book?.title || 'Book'}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Issued {formatDate(loan.issued_at)} · Due {formatDate(loan.due_date)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap ${
                            timing.tone === 'overdue'
                              ? 'text-red-700'
                              : timing.tone === 'due-soon'
                                ? 'text-amber-700'
                                : 'text-blue-700'
                          }`}
                        >
                          {timing.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Borrowing History */}
            <div>
              <h3 className="text-xs font-semibold text-slate-500">
                Borrowing History ({selectedMemberLoans.history.length})
              </h3>
              {selectedMemberLoans.history.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No past returned books yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedMemberLoans.history.map((loan) => (
                    <div key={loan.id} className="flex items-center justify-between gap-4 p-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          {loan.book?.title || 'Book'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Issued {formatDate(loan.issued_at)} · Returned{' '}
                          {formatDate(loan.returned_at)}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-emerald-700">Returned</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Fines Summary */}
            {selectedMemberFines.length > 0 ? (
              <div>
                <h3 className="text-xs font-semibold text-slate-500">
                  Fines ({selectedMemberFines.length})
                </h3>
                <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedMemberFines.map((fine) => (
                    <div key={fine.id} className="flex items-center justify-between gap-4 p-3">
                      <div>
                        <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(Number(fine.amount))}
                        </p>
                        <p className="text-xs text-slate-500">
                          Recorded {formatDate(fine.created_at)}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          fine.paid ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {fine.paid ? `Paid · ${formatDate(fine.paid_at)}` : 'Unpaid'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
