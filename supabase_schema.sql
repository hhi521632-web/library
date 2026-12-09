-- ============================================================================
-- FolioDesk — Multi-Library Management System Schema & RLS Policies
-- Run this complete script in your Supabase Project -> SQL Editor.
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Tables
CREATE TABLE IF NOT EXISTS public.libraries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  city TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('librarian', 'member')),
  library_id UUID NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  library_id UUID NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  author TEXT NOT NULL CHECK (char_length(trim(author)) > 0),
  isbn TEXT NOT NULL CHECK (char_length(trim(isbn)) > 0),
  category TEXT NOT NULL CHECK (char_length(trim(category)) > 0),
  shelf_location TEXT NOT NULL DEFAULT '',
  total_copies INTEGER NOT NULL DEFAULT 1 CHECK (total_copies >= 0),
  available_copies INTEGER NOT NULL DEFAULT 1 CHECK (available_copies >= 0 AND available_copies <= total_copies),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  library_id UUID NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  member_code TEXT NOT NULL CHECK (char_length(trim(member_code)) > 0),
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email TEXT NOT NULL CHECK (char_length(trim(email)) > 0),
  phone TEXT NOT NULL DEFAULT '',
  max_books_allowed INTEGER NOT NULL DEFAULT 3 CHECK (max_books_allowed >= 1 AND max_books_allowed <= 50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (library_id, member_code),
  UNIQUE (library_id, email)
);

CREATE TABLE IF NOT EXISTS public.loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  library_id UUID NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  book_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_date DATE NOT NULL,
  returned_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'returned', 'overdue'))
);

CREATE TABLE IF NOT EXISTS public.fines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  library_id UUID NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  loan_id UUID NOT NULL UNIQUE REFERENCES public.loans(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  paid BOOLEAN NOT NULL DEFAULT false,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Indexes for multi-library query performance
CREATE INDEX IF NOT EXISTS idx_profiles_library_id ON public.profiles(library_id);
CREATE INDEX IF NOT EXISTS idx_books_library_id ON public.books(library_id);
CREATE INDEX IF NOT EXISTS idx_members_library_id ON public.members(library_id);
CREATE INDEX IF NOT EXISTS idx_members_user_id ON public.members(user_id);
CREATE INDEX IF NOT EXISTS idx_loans_library_id ON public.loans(library_id);
CREATE INDEX IF NOT EXISTS idx_loans_member_id ON public.loans(member_id);
CREATE INDEX IF NOT EXISTS idx_loans_book_id ON public.loans(book_id);
CREATE INDEX IF NOT EXISTS idx_fines_library_id ON public.fines(library_id);
CREATE INDEX IF NOT EXISTS idx_fines_member_id ON public.fines(member_id);

-- 4. Helper functions for RLS (SECURITY DEFINER prevents recursive policy lookups)
CREATE OR REPLACE FUNCTION public.get_my_library_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT library_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_librarian()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'librarian'
  );
$$;

-- 5. Integrity triggers
-- Prevent deleting a book if any copies are currently issued out
CREATE OR REPLACE FUNCTION public.prevent_delete_issued_book()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.loans
    WHERE book_id = OLD.id AND returned_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot delete book "%" because copies are currently issued out.', OLD.title;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_delete_issued_book ON public.books;
CREATE TRIGGER trg_prevent_delete_issued_book
  BEFORE DELETE ON public.books
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delete_issued_book();

-- Automatically link member row to existing auth profile email if present
CREATE OR REPLACE FUNCTION public.link_member_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
BEGIN
  IF NEW.user_id IS NULL THEN
    SELECT id INTO v_user_id
    FROM public.profiles
    WHERE library_id = NEW.library_id
      AND lower(email) = lower(NEW.email)
    LIMIT 1;
    IF v_user_id IS NOT NULL THEN
      NEW.user_id := v_user_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_member_to_profile ON public.members;
CREATE TRIGGER trg_link_member_to_profile
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.link_member_to_profile();

-- 6. Auth signup trigger: creates library (when registering a new library),
--    creates profile, and links/creates member record for member signups.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_full_name TEXT;
  v_library_id_text TEXT;
  v_library_id UUID;
  v_library_name TEXT;
  v_library_city TEXT;
  v_existing_member_id UUID;
  v_member_code TEXT;
BEGIN
  v_role := COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'role'), ''), 'member');
  IF v_role NOT IN ('librarian', 'member') THEN
    v_role := 'member';
  END IF;

  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(NEW.email, 'User'), '@', 1)
  );

  v_library_id_text := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'library_id', '')), '');

  IF v_library_id_text IS NOT NULL THEN
    BEGIN
      v_library_id := v_library_id_text::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Invalid Library ID format.';
    END;

    IF NOT EXISTS (SELECT 1 FROM public.libraries WHERE id = v_library_id) THEN
      RAISE EXCEPTION 'No library found matching the provided Library ID.';
    END IF;
  ELSE
    -- Creating a new library during librarian registration
    IF v_role <> 'librarian' THEN
      RAISE EXCEPTION 'Members must provide a valid Library ID to join a library.';
    END IF;

    v_library_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'library_name', '')), '');
    v_library_city := COALESCE(trim(COALESCE(NEW.raw_user_meta_data->>'library_city', '')), '');

    IF v_library_name IS NULL THEN
      RAISE EXCEPTION 'Library name is required when registering a new library.';
    END IF;

    INSERT INTO public.libraries (name, city)
    VALUES (v_library_name, v_library_city)
    RETURNING id INTO v_library_id;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, role, library_id)
  VALUES (NEW.id, v_full_name, COALESCE(NEW.email, ''), v_role, v_library_id)
  ON CONFLICT (id) DO UPDATE
    SET full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        role = EXCLUDED.role,
        library_id = EXCLUDED.library_id;

  IF v_role = 'member' THEN
    SELECT id INTO v_existing_member_id
    FROM public.members
    WHERE library_id = v_library_id
      AND lower(email) = lower(COALESCE(NEW.email, ''))
    LIMIT 1;

    IF v_existing_member_id IS NOT NULL THEN
      UPDATE public.members
      SET user_id = NEW.id
      WHERE id = v_existing_member_id;
    ELSE
      v_member_code := 'MEM-' || upper(substr(replace(NEW.id::TEXT, '-', ''), 1, 6));
      INSERT INTO public.members (library_id, user_id, member_code, full_name, email, phone, max_books_allowed)
      VALUES (v_library_id, NEW.id, v_member_code, v_full_name, COALESCE(NEW.email, ''), '', 3);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 7. Enable Row Level Security (RLS)
ALTER TABLE public.libraries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fines ENABLE ROW LEVEL SECURITY;

-- Libraries policies
DROP POLICY IF EXISTS "Users can view their own library" ON public.libraries;
CREATE POLICY "Users can view their own library"
  ON public.libraries FOR SELECT
  TO authenticated
  USING (id = public.get_my_library_id());

DROP POLICY IF EXISTS "Librarians can update their own library" ON public.libraries;
CREATE POLICY "Librarians can update their own library"
  ON public.libraries FOR UPDATE
  TO authenticated
  USING (id = public.get_my_library_id() AND public.is_librarian())
  WITH CHECK (id = public.get_my_library_id() AND public.is_librarian());

-- Profiles policies
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS "Librarians can view profiles in their library" ON public.profiles;
CREATE POLICY "Librarians can view profiles in their library"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Users can update own profile name" ON public.profiles;
CREATE POLICY "Users can update own profile name"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid() AND library_id = public.get_my_library_id() AND role = public.get_my_role());

-- Books policies (Multi-library isolated)
DROP POLICY IF EXISTS "Library members and librarians can view library books" ON public.books;
CREATE POLICY "Library members and librarians can view library books"
  ON public.books FOR SELECT
  TO authenticated
  USING (library_id = public.get_my_library_id());

DROP POLICY IF EXISTS "Librarians can insert books in their library" ON public.books;
CREATE POLICY "Librarians can insert books in their library"
  ON public.books FOR INSERT
  TO authenticated
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Librarians can update books in their library" ON public.books;
CREATE POLICY "Librarians can update books in their library"
  ON public.books FOR UPDATE
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian())
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Librarians can delete books in their library" ON public.books;
CREATE POLICY "Librarians can delete books in their library"
  ON public.books FOR DELETE
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian());

-- Members policies (Multi-library isolated)
DROP POLICY IF EXISTS "Librarians can view all members in their library" ON public.members;
CREATE POLICY "Librarians can view all members in their library"
  ON public.members FOR SELECT
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Members can view their own member record" ON public.members;
CREATE POLICY "Members can view their own member record"
  ON public.members FOR SELECT
  TO authenticated
  USING (library_id = public.get_my_library_id() AND user_id = auth.uid());

DROP POLICY IF EXISTS "Librarians can insert members in their library" ON public.members;
CREATE POLICY "Librarians can insert members in their library"
  ON public.members FOR INSERT
  TO authenticated
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Librarians can update members in their library" ON public.members;
CREATE POLICY "Librarians can update members in their library"
  ON public.members FOR UPDATE
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian())
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Librarians can delete members in their library" ON public.members;
CREATE POLICY "Librarians can delete members in their library"
  ON public.members FOR DELETE
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian());

-- Loans policies (Multi-library isolated)
DROP POLICY IF EXISTS "Librarians can view all loans in their library" ON public.loans;
CREATE POLICY "Librarians can view all loans in their library"
  ON public.loans FOR SELECT
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Members can view their own loans" ON public.loans;
CREATE POLICY "Members can view their own loans"
  ON public.loans FOR SELECT
  TO authenticated
  USING (
    library_id = public.get_my_library_id()
    AND EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.id = loans.member_id
        AND m.library_id = public.get_my_library_id()
        AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Librarians can insert loans in their library" ON public.loans;
CREATE POLICY "Librarians can insert loans in their library"
  ON public.loans FOR INSERT
  TO authenticated
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Librarians can update loans in their library" ON public.loans;
CREATE POLICY "Librarians can update loans in their library"
  ON public.loans FOR UPDATE
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian())
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

-- Fines policies (Multi-library isolated)
DROP POLICY IF EXISTS "Librarians can view all fines in their library" ON public.fines;
CREATE POLICY "Librarians can view all fines in their library"
  ON public.fines FOR SELECT
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Members can view their own fines" ON public.fines;
CREATE POLICY "Members can view their own fines"
  ON public.fines FOR SELECT
  TO authenticated
  USING (
    library_id = public.get_my_library_id()
    AND EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.id = fines.member_id
        AND m.library_id = public.get_my_library_id()
        AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Librarians can insert fines in their library" ON public.fines;
CREATE POLICY "Librarians can insert fines in their library"
  ON public.fines FOR INSERT
  TO authenticated
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

DROP POLICY IF EXISTS "Librarians can update fines in their library" ON public.fines;
CREATE POLICY "Librarians can update fines in their library"
  ON public.fines FOR UPDATE
  TO authenticated
  USING (library_id = public.get_my_library_id() AND public.is_librarian())
  WITH CHECK (library_id = public.get_my_library_id() AND public.is_librarian());

-- 8. Atomic RPC Functions for Circulation & Onboarding

-- Public single-library lookup by exact UUID (for sign-up verification)
CREATE OR REPLACE FUNCTION public.get_library_public_info(p_library_id UUID)
RETURNS TABLE (id UUID, name TEXT, city TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.name, l.city
  FROM public.libraries l
  WHERE l.id = p_library_id
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_library_public_info(UUID) TO anon, authenticated;

-- List registered libraries (name & city) for member sign-up selection
CREATE OR REPLACE FUNCTION public.list_libraries_public()
RETURNS TABLE (id UUID, name TEXT, city TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.name, l.city
  FROM public.libraries l
  ORDER BY l.name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.list_libraries_public() TO anon, authenticated;

-- Onboarding fallback if an authenticated user does not yet have a profile
CREATE OR REPLACE FUNCTION public.complete_library_onboarding(
  p_full_name TEXT,
  p_role TEXT,
  p_library_id UUID DEFAULT NULL,
  p_library_name TEXT DEFAULT NULL,
  p_library_city TEXT DEFAULT ''
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_library_id UUID;
  v_profile public.profiles;
  v_member_code TEXT;
  v_existing_member_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
    RETURN v_profile;
  END IF;

  IF p_role NOT IN ('librarian', 'member') THEN
    RAISE EXCEPTION 'Invalid role.';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  IF p_library_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.libraries WHERE id = p_library_id) THEN
      RAISE EXCEPTION 'Library ID not found.';
    END IF;
    v_library_id := p_library_id;
  ELSE
    IF p_role <> 'librarian' OR NULLIF(trim(COALESCE(p_library_name, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Library name is required to create a new library.';
    END IF;

    INSERT INTO public.libraries (name, city)
    VALUES (trim(p_library_name), COALESCE(trim(p_library_city), ''))
    RETURNING id INTO v_library_id;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, role, library_id)
  VALUES (v_uid, trim(p_full_name), COALESCE(v_email, ''), p_role, v_library_id)
  RETURNING * INTO v_profile;

  IF p_role = 'member' THEN
    SELECT id INTO v_existing_member_id
    FROM public.members
    WHERE library_id = v_library_id AND lower(email) = lower(COALESCE(v_email, ''))
    LIMIT 1;

    IF v_existing_member_id IS NOT NULL THEN
      UPDATE public.members SET user_id = v_uid WHERE id = v_existing_member_id;
    ELSE
      v_member_code := 'MEM-' || upper(substr(replace(v_uid::TEXT, '-', ''), 1, 6));
      INSERT INTO public.members (library_id, user_id, member_code, full_name, email, phone, max_books_allowed)
      VALUES (v_library_id, v_uid, v_member_code, trim(p_full_name), COALESCE(v_email, ''), '', 3);
    END IF;
  END IF;

  RETURN v_profile;
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_library_onboarding(TEXT, TEXT, UUID, TEXT, TEXT) TO authenticated;

-- Atomic Issue Book RPC
CREATE OR REPLACE FUNCTION public.issue_book(
  p_book_id UUID,
  p_member_id UUID,
  p_due_date DATE
)
RETURNS public.loans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_library_id UUID;
  v_role TEXT;
  v_book public.books;
  v_member public.members;
  v_active_loans INTEGER;
  v_loan public.loans;
  v_status TEXT;
BEGIN
  SELECT library_id, role INTO v_library_id, v_role
  FROM public.profiles
  WHERE id = auth.uid();

  IF v_library_id IS NULL OR v_role <> 'librarian' THEN
    RAISE EXCEPTION 'Only librarians can issue books.';
  END IF;

  IF p_due_date IS NULL THEN
    RAISE EXCEPTION 'Due date is required.';
  END IF;

  SELECT * INTO v_book
  FROM public.books
  WHERE id = p_book_id AND library_id = v_library_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Book not found in your library.';
  END IF;

  IF v_book.available_copies <= 0 THEN
    RAISE EXCEPTION 'No copies of "%" are currently available.', v_book.title;
  END IF;

  SELECT * INTO v_member
  FROM public.members
  WHERE id = p_member_id AND library_id = v_library_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found in your library.';
  END IF;

  SELECT count(*) INTO v_active_loans
  FROM public.loans
  WHERE member_id = p_member_id
    AND library_id = v_library_id
    AND returned_at IS NULL;

  IF v_active_loans >= v_member.max_books_allowed THEN
    RAISE EXCEPTION 'Member "%" has reached their maximum borrowing limit (% books).', v_member.full_name, v_member.max_books_allowed;
  END IF;

  v_status := CASE WHEN p_due_date < CURRENT_DATE THEN 'overdue' ELSE 'issued' END;

  INSERT INTO public.loans (library_id, book_id, member_id, due_date, status)
  VALUES (v_library_id, p_book_id, p_member_id, p_due_date, v_status)
  RETURNING * INTO v_loan;

  UPDATE public.books
  SET available_copies = available_copies - 1
  WHERE id = p_book_id;

  RETURN v_loan;
END;
$$;

GRANT EXECUTE ON FUNCTION public.issue_book(UUID, UUID, DATE) TO authenticated;

-- Atomic Return Book RPC (calculates Rs. 5 per overdue day)
CREATE OR REPLACE FUNCTION public.return_book(
  p_loan_id UUID,
  p_fine_per_day NUMERIC DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_library_id UUID;
  v_role TEXT;
  v_loan public.loans;
  v_overdue_days INTEGER;
  v_fine_amount NUMERIC(10, 2) := 0;
  v_fine_id UUID;
BEGIN
  SELECT library_id, role INTO v_library_id, v_role
  FROM public.profiles
  WHERE id = auth.uid();

  IF v_library_id IS NULL OR v_role <> 'librarian' THEN
    RAISE EXCEPTION 'Only librarians can process returns.';
  END IF;

  SELECT * INTO v_loan
  FROM public.loans
  WHERE id = p_loan_id AND library_id = v_library_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan record not found in your library.';
  END IF;

  IF v_loan.returned_at IS NOT NULL THEN
    RAISE EXCEPTION 'This loan has already been marked as returned.';
  END IF;

  UPDATE public.loans
  SET returned_at = now(),
      status = 'returned'
  WHERE id = p_loan_id;

  UPDATE public.books
  SET available_copies = LEAST(total_copies, available_copies + 1)
  WHERE id = v_loan.book_id AND library_id = v_library_id;

  v_overdue_days := GREATEST(0, (CURRENT_DATE - v_loan.due_date));

  IF v_overdue_days > 0 THEN
    v_fine_amount := v_overdue_days * GREATEST(0, COALESCE(p_fine_per_day, 5));
    INSERT INTO public.fines (library_id, loan_id, member_id, amount, paid)
    VALUES (v_library_id, p_loan_id, v_loan.member_id, v_fine_amount, false)
    RETURNING id INTO v_fine_id;
  END IF;

  RETURN jsonb_build_object(
    'loan_id', p_loan_id,
    'overdue_days', v_overdue_days,
    'fine_amount', v_fine_amount,
    'fine_id', v_fine_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.return_book(UUID, NUMERIC) TO authenticated;
