import React, { useEffect, useState } from 'react';
import { AlertCircle, BookOpen, Loader2, LogOut } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getErrorMessage } from '../lib/format';
import { useToast } from './Toast';
import type { Profile, UserRole } from '../types/database';

interface OnboardingViewProps {
  userEmail: string;
  onCompleted: (profile: Profile) => void;
  onSignOut: () => void;
}

interface PublicLibraryOption {
  id: string;
  name: string;
  city: string;
}

export function OnboardingView({ userEmail, onCompleted, onSignOut }: OnboardingViewProps) {
  const { showToast } = useToast();
  const [fullName, setFullName] = useState(userEmail.split('@')[0] || '');
  const [role, setRole] = useState<UserRole>('librarian');
  const [libraryName, setLibraryName] = useState('');
  const [libraryCity, setLibraryCity] = useState('');
  const [libraryId, setLibraryId] = useState('');
  const [librariesList, setLibrariesList] = useState<PublicLibraryOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || role !== 'member') return;
    supabase.rpc('list_libraries_public').then(({ data, error: rpcErr }) => {
      if (!rpcErr && Array.isArray(data)) {
        const list = data as PublicLibraryOption[];
        setLibrariesList(list);
        if (list.length === 1) {
          setLibraryId(list[0].id);
        }
      }
    });
  }, [role]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!supabase) return;

    if (!fullName.trim()) {
      setError('Full name is required.');
      return;
    }

    const joining = role === 'member';
    if (joining && !libraryId) {
      setError('Please select a library.');
      return;
    }
    if (!joining && !libraryName.trim()) {
      setError('Library name is required.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: rpcError } = await supabase.rpc('complete_library_onboarding', {
        p_full_name: fullName.trim(),
        p_role: role,
        p_library_id: joining ? libraryId.trim() : null,
        p_library_name: joining ? null : libraryName.trim(),
        p_library_city: joining ? '' : libraryCity.trim(),
      });

      if (rpcError) {
        setError(rpcError.message);
        return;
      }

      showToast('success', 'Workspace configured', 'Your profile is linked to the library.');
      onCompleted(data as Profile);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to complete onboarding.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-white">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="text-base font-bold text-slate-900">Complete Library Setup</span>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Signed in as <span className="font-medium text-slate-700">{userEmail}</span>. Link your
          account to a library workspace to continue.
        </p>

        {error ? (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="onboard-name" className="block text-xs font-medium text-slate-700">
              Full name
            </label>
            <input
              id="onboard-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">Role</span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole('librarian')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  role === 'librarian'
                    ? 'border-blue-600 bg-blue-50 text-blue-900'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                Librarian
              </button>
              <button
                type="button"
                onClick={() => setRole('member')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  role === 'member'
                    ? 'border-blue-600 bg-blue-50 text-blue-900'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                Member
              </button>
            </div>
          </div>

          {role === 'librarian' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Library name</label>
                <input
                  type="text"
                  required
                  value={libraryName}
                  onChange={(e) => setLibraryName(e.target.value)}
                  placeholder="Central Library"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">City</label>
                <input
                  type="text"
                  value={libraryCity}
                  onChange={(e) => setLibraryCity(e.target.value)}
                  placeholder="Mumbai"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-700">Select library</label>
              <select
                required
                value={libraryId}
                onChange={(e) => setLibraryId(e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Choose your library...</option>
                {librariesList.map((lib) => (
                  <option key={lib.id} value={lib.id}>
                    {lib.name}
                    {lib.city ? ` · ${lib.city}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Continue to Workspace'}
          </button>
        </form>
      </div>
    </div>
  );
}
