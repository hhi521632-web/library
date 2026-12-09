import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeftRight,
  BookMarked,
  BookOpen,
  LayoutDashboard,
  Loader2,
  LogOut,
  ReceiptIndianRupee,
  RefreshCw,
  Users,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { getErrorMessage } from './lib/format';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingView } from './components/OnboardingView';
import { DashboardView } from './components/DashboardView';
import { CatalogView } from './components/CatalogView';
import { MembersView } from './components/MembersView';
import { CirculationView } from './components/CirculationView';
import { FinesView } from './components/FinesView';
import { MyLoansView } from './components/MyLoansView';
import { ToastProvider, useToast } from './components/Toast';
import type { AppPage, Book, Fine, Library, Loan, Member, Profile } from './types/database';

interface NavItem {
  id: AppPage;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const LIBRARIAN_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'catalog', label: 'Book Catalog', shortLabel: 'Catalog', icon: BookOpen },
  { id: 'members', label: 'Members', shortLabel: 'Members', icon: Users },
  { id: 'circulation', label: 'Issue & Return', shortLabel: 'Desk', icon: ArrowLeftRight },
  { id: 'fines', label: 'Fines Tracker', shortLabel: 'Fines', icon: ReceiptIndianRupee },
];

const MEMBER_NAV: NavItem[] = [
  { id: 'catalog', label: 'Book Catalog', shortLabel: 'Catalog', icon: BookOpen },
  { id: 'my-loans', label: 'My Loans & Fines', shortLabel: 'My Loans', icon: BookMarked },
];

function LibraryWorkspace() {
  const { showToast } = useToast();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);

  const [profileLoading, setProfileLoading] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [library, setLibrary] = useState<Library | null>(null);

  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [dataLoading, setDataLoading] = useState(false);
  const [books, setBooks] = useState<Book[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [fines, setFines] = useState<Fine[]>([]);

  const loadWorkspaceData = useCallback(
    async (activeProfile: Profile) => {
      if (!supabase) return;
      setDataLoading(true);
      try {
        const isLibrarian = activeProfile.role === 'librarian';

        const [libraryRes, booksRes] = await Promise.all([
          supabase
            .from('libraries')
            .select('*')
            .eq('id', activeProfile.library_id)
            .maybeSingle(),
          supabase
            .from('books')
            .select('*')
            .eq('library_id', activeProfile.library_id)
            .order('title', { ascending: true }),
        ]);

        if (libraryRes.error) throw libraryRes.error;
        if (booksRes.error) throw booksRes.error;

        setLibrary((libraryRes.data as Library | null) ?? null);
        setBooks((booksRes.data as Book[]) ?? []);

        if (isLibrarian) {
          const [membersRes, loansRes, finesRes] = await Promise.all([
            supabase
              .from('members')
              .select('*')
              .eq('library_id', activeProfile.library_id)
              .order('full_name', { ascending: true }),
            supabase
              .from('loans')
              .select(
                '*, book:books(id, title, author, isbn, shelf_location), member:members(id, member_code, full_name, email, phone)'
              )
              .eq('library_id', activeProfile.library_id)
              .order('issued_at', { ascending: false }),
            supabase
              .from('fines')
              .select(
                '*, loan:loans(id, issued_at, due_date, returned_at, book_id, book:books(id, title, isbn)), member:members(id, member_code, full_name, email)'
              )
              .eq('library_id', activeProfile.library_id)
              .order('created_at', { ascending: false }),
          ]);

          if (membersRes.error) throw membersRes.error;
          if (loansRes.error) throw loansRes.error;
          if (finesRes.error) throw finesRes.error;

          setMembers((membersRes.data as Member[]) ?? []);
          setLoans((loansRes.data as Loan[]) ?? []);
          setFines((finesRes.data as Fine[]) ?? []);
        } else {
          const [memberRes, loansRes, finesRes] = await Promise.all([
            supabase
              .from('members')
              .select('*')
              .eq('library_id', activeProfile.library_id)
              .eq('user_id', activeProfile.id)
              .maybeSingle(),
            supabase
              .from('loans')
              .select('*, book:books(id, title, author, isbn, shelf_location)')
              .eq('library_id', activeProfile.library_id)
              .order('issued_at', { ascending: false }),
            supabase
              .from('fines')
              .select(
                '*, loan:loans(id, issued_at, due_date, returned_at, book_id, book:books(id, title, isbn))'
              )
              .eq('library_id', activeProfile.library_id)
              .order('created_at', { ascending: false }),
          ]);

          if (memberRes.error) throw memberRes.error;
          if (loansRes.error) throw loansRes.error;
          if (finesRes.error) throw finesRes.error;

          setMembers(memberRes.data ? [memberRes.data as Member] : []);
          setLoans((loansRes.data as Loan[]) ?? []);
          setFines((finesRes.data as Fine[]) ?? []);
        }
      } catch (err) {
        showToast('error', 'Could not load library data', getErrorMessage(err));
      } finally {
        setDataLoading(false);
      }
    },
    [showToast]
  );

  const loadUserProfile = useCallback(
    async (authUser: User) => {
      if (!supabase) return;
      setProfileLoading(true);
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', authUser.id)
          .maybeSingle();

        if (error) throw error;

        if (data) {
          const loadedProfile = data as Profile;
          setProfile(loadedProfile);
          setActivePage((prev) => {
            if (loadedProfile.role === 'member' && prev !== 'catalog' && prev !== 'my-loans') {
              return 'catalog';
            }
            if (loadedProfile.role === 'librarian' && prev === 'my-loans') {
              return 'dashboard';
            }
            return prev;
          });
          await loadWorkspaceData(loadedProfile);
        } else {
          setProfile(null);
        }
      } catch (err) {
        showToast('error', 'Failed to load profile', getErrorMessage(err));
      } finally {
        setProfileLoading(false);
      }
    },
    [loadWorkspaceData, showToast]
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthReady(true);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!mounted) return;
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        loadUserProfile(currentUser);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      }
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setLibrary(null);
        setBooks([]);
        setMembers([]);
        setLoans([]);
        setFines([]);
        setIsRecoveryMode(false);
      } else if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        loadUserProfile(nextUser);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserProfile]);

  const handleSignOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      showToast('error', 'Sign out failed', error.message);
      return;
    }
    showToast('info', 'Signed out', 'You have been logged out.');
  };

  const navItems = useMemo(
    () => (profile?.role === 'librarian' ? LIBRARIAN_NAV : MEMBER_NAV),
    [profile?.role]
  );

  const currentNavLabel = useMemo(
    () => navItems.find((n) => n.id === activePage)?.label ?? 'Workspace',
    [navItems, activePage]
  );

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-blue-700" />
      </div>
    );
  }

  if (!user || isRecoveryMode) {
    return (
      <AuthScreen
        initialMode={isRecoveryMode ? 'recovery' : 'login'}
        onPasswordRecovered={() => {
          setIsRecoveryMode(false);
          if (user) loadUserProfile(user);
        }}
      />
    );
  }

  if (profileLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-blue-700" />
        <p className="text-xs font-medium text-slate-500">Loading library workspace...</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <OnboardingView
        userEmail={user.email ?? ''}
        onCompleted={async (createdProfile) => {
          setProfile(createdProfile);
          setActivePage(createdProfile.role === 'librarian' ? 'dashboard' : 'catalog');
          await loadWorkspaceData(createdProfile);
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:flex">
        <div className="border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-white">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-base font-bold tracking-tight text-slate-900">FolioDesk</span>
          </div>
          {library ? (
            <p className="mt-2 truncate text-xs text-slate-500" title={library.name}>
              {library.name}
              {library.city ? ` · ${library.city}` : ''}
            </p>
          ) : null}
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 font-semibold text-blue-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <div className="mb-3">
            <p className="truncate text-sm font-semibold text-slate-900">{profile.full_name}</p>
            <p className="truncate text-xs text-slate-500">
              {profile.role === 'librarian' ? 'Librarian' : 'Member'} · {profile.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-1 flex-col pb-20 lg:pl-64 lg:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
              {currentNavLabel}
            </h1>
            <p className="truncate text-xs text-slate-500 lg:hidden">
              {library?.name || 'FolioDesk'} ·{' '}
              {profile.role === 'librarian' ? 'Librarian' : 'Member'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadWorkspaceData(profile)}
              disabled={dataLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              aria-label="Refresh workspace data"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 lg:hidden whitespace-nowrap"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {profile.role === 'librarian' && activePage === 'dashboard' ? (
            <DashboardView
              books={books}
              loans={loans}
              fines={fines}
              loading={dataLoading}
              onNavigate={setActivePage}
            />
          ) : null}

          {activePage === 'catalog' ? (
            <CatalogView
              libraryId={profile.library_id}
              role={profile.role}
              books={books}
              loans={loans}
              loading={dataLoading}
              onRefresh={() => loadWorkspaceData(profile)}
            />
          ) : null}

          {profile.role === 'librarian' && activePage === 'members' ? (
            <MembersView
              libraryId={profile.library_id}
              members={members}
              loans={loans}
              fines={fines}
              loading={dataLoading}
              onRefresh={() => loadWorkspaceData(profile)}
            />
          ) : null}

          {profile.role === 'librarian' && activePage === 'circulation' ? (
            <CirculationView
              books={books}
              members={members}
              loans={loans}
              loading={dataLoading}
              onRefresh={() => loadWorkspaceData(profile)}
            />
          ) : null}

          {profile.role === 'librarian' && activePage === 'fines' ? (
            <FinesView
              libraryId={profile.library_id}
              fines={fines}
              loans={loans}
              loading={dataLoading}
              onRefresh={() => loadWorkspaceData(profile)}
              onNavigate={setActivePage}
            />
          ) : null}

          {profile.role === 'member' && activePage === 'my-loans' ? (
            <MyLoansView
              member={members[0] ?? null}
              loans={loans}
              fines={fines}
              loading={dataLoading}
            />
          ) : null}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white px-1 py-1.5 lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
                active ? 'font-semibold text-blue-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <LibraryWorkspace />
    </ToastProvider>
  );
}
