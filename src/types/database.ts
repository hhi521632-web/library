export type UserRole = 'librarian' | 'member';

export type LoanStatus = 'issued' | 'returned' | 'overdue';

export interface Library {
  id: string;
  name: string;
  city: string;
  created_at: string;
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  library_id: string;
  created_at: string;
}

export interface Book {
  id: string;
  library_id: string;
  title: string;
  author: string;
  isbn: string;
  category: string;
  shelf_location: string;
  total_copies: number;
  available_copies: number;
  created_at: string;
}

export interface Member {
  id: string;
  library_id: string;
  user_id: string | null;
  member_code: string;
  full_name: string;
  email: string;
  phone: string;
  max_books_allowed: number;
  created_at: string;
}

export interface Loan {
  id: string;
  library_id: string;
  book_id: string;
  member_id: string;
  issued_at: string;
  due_date: string;
  returned_at: string | null;
  status: LoanStatus;
  book?: Pick<Book, 'id' | 'title' | 'author' | 'isbn' | 'shelf_location'> | null;
  member?: Pick<Member, 'id' | 'member_code' | 'full_name' | 'email' | 'phone'> | null;
}

export interface Fine {
  id: string;
  library_id: string;
  loan_id: string;
  member_id: string;
  amount: number;
  paid: boolean;
  paid_at: string | null;
  created_at: string;
  loan?: Pick<Loan, 'id' | 'issued_at' | 'due_date' | 'returned_at' | 'book_id'> & {
    book?: Pick<Book, 'id' | 'title' | 'isbn'> | null;
  } | null;
  member?: Pick<Member, 'id' | 'member_code' | 'full_name' | 'email'> | null;
}

export type AppPage =
  | 'dashboard'
  | 'catalog'
  | 'members'
  | 'circulation'
  | 'fines'
  | 'my-loans';
