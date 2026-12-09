import React, { useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getErrorMessage } from '../lib/format';
import { Modal } from './Modal';
import { useToast } from './Toast';
import type { Book, Loan, UserRole } from '../types/database';

interface CatalogViewProps {
  libraryId: string;
  role: UserRole;
  books: Book[];
  loans: Loan[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

interface BookFormState {
  title: string;
  author: string;
  isbn: string;
  category: string;
  shelf_location: string;
  total_copies: string;
  available_copies: string;
}

const emptyBookForm: BookFormState = {
  title: '',
  author: '',
  isbn: '',
  category: '',
  shelf_location: '',
  total_copies: '1',
  available_copies: '1',
};

export function CatalogView({
  libraryId,
  role,
  books,
  loans,
  loading,
  onRefresh,
}: CatalogViewProps) {
  const { showToast } = useToast();
  const isLibrarian = role === 'librarian';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [availableOnly, setAvailableOnly] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [form, setForm] = useState<BookFormState>(emptyBookForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeLoansByBook = useMemo(() => {
    const counts = new Map<string, number>();
    for (const loan of loans) {
      if (!loan.returned_at) {
        counts.set(loan.book_id, (counts.get(loan.book_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [loans]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const book of books) {
      if (book.category.trim()) set.add(book.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books.filter((book) => {
      if (availableOnly && book.available_copies <= 0) return false;
      if (selectedCategory !== 'all' && book.category.trim() !== selectedCategory) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        book.author.toLowerCase().includes(q) ||
        book.isbn.toLowerCase().includes(q) ||
        book.category.toLowerCase().includes(q)
      );
    });
  }, [books, searchQuery, selectedCategory, availableOnly]);

  const openAddModal = () => {
    setEditingBook(null);
    setForm(emptyBookForm);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (book: Book) => {
    setEditingBook(book);
    setForm({
      title: book.title,
      author: book.author,
      isbn: book.isbn,
      category: book.category,
      shelf_location: book.shelf_location,
      total_copies: String(book.total_copies),
      available_copies: String(book.available_copies),
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!supabase) return;

    const title = form.title.trim();
    const author = form.author.trim();
    const isbn = form.isbn.trim();
    const category = form.category.trim();
    const shelfLocation = form.shelf_location.trim();
    const totalCopies = Number.parseInt(form.total_copies, 10);
    const availableCopies = Number.parseInt(form.available_copies, 10);

    if (!title || !author || !isbn || !category) {
      setFormError('Title, author, ISBN, and category are required.');
      return;
    }
    if (!Number.isFinite(totalCopies) || totalCopies < 0) {
      setFormError('Total copies must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(availableCopies) || availableCopies < 0) {
      setFormError('Available copies must be 0 or greater.');
      return;
    }
    if (availableCopies > totalCopies) {
      setFormError('Available copies cannot exceed total copies.');
      return;
    }

    if (editingBook) {
      const issuedOut = activeLoansByBook.get(editingBook.id) ?? 0;
      if (totalCopies < issuedOut) {
        setFormError(
          `Cannot reduce total copies below ${issuedOut} because ${issuedOut} ${
            issuedOut === 1 ? 'copy is' : 'copies are'
          } currently issued out.`
        );
        return;
      }
    }

    setSaving(true);
    try {
      if (editingBook) {
        const { error } = await supabase
          .from('books')
          .update({
            title,
            author,
            isbn,
            category,
            shelf_location: shelfLocation,
            total_copies: totalCopies,
            available_copies: availableCopies,
          })
          .eq('id', editingBook.id)
          .eq('library_id', libraryId);

        if (error) {
          setFormError(error.message);
          return;
        }
        showToast('success', 'Book updated', `"${title}" has been updated.`);
      } else {
        const { error } = await supabase.from('books').insert({
          library_id: libraryId,
          title,
          author,
          isbn,
          category,
          shelf_location: shelfLocation,
          total_copies: totalCopies,
          available_copies: availableCopies,
        });

        if (error) {
          setFormError(error.message);
          return;
        }
        showToast('success', 'Book added', `"${title}" was added to the catalog.`);
      }

      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(getErrorMessage(err, 'Unable to save book.'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBook || !supabase) return;
    const activeLoansCount = activeLoansByBook.get(deletingBook.id) ?? 0;
    const hasIssuedDifference = deletingBook.available_copies < deletingBook.total_copies;

    if (activeLoansCount > 0 || hasIssuedDifference) {
      showToast(
        'error',
        'Cannot delete book',
        `"${deletingBook.title}" currently has copies issued out.`
      );
      setDeletingBook(null);
      return;
    }

    setDeleting(true);
    try {
      const { error } = await supabase
        .from('books')
        .delete()
        .eq('id', deletingBook.id)
        .eq('library_id', libraryId);

      if (error) {
        showToast('error', 'Delete failed', error.message);
        return;
      }

      showToast('success', 'Book deleted', `"${deletingBook.title}" was removed from the catalog.`);
      setDeletingBook(null);
      await onRefresh();
    } catch (err) {
      showToast('error', 'Delete failed', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Search and filter toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by title, author, ISBN, or category..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAvailableOnly((prev) => !prev)}
            className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              availableOnly
                ? 'border-blue-600 bg-blue-50 text-blue-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Available Only
          </button>
        </div>

        {isLibrarian ? (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Book</span>
          </button>
        ) : null}
      </div>

      {/* Catalog table / mobile list */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-4">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-14 animate-pulse rounded bg-slate-100 my-2" />
            ))}
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {books.length === 0 ? 'No books in your catalog yet' : 'No matching books found'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {books.length === 0 && isLibrarian
                ? 'Add your first book to begin managing inventory and circulation.'
                : 'Try clearing your search query or disabling the Available Only filter.'}
            </p>
            {books.length === 0 && isLibrarian ? (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Book</span>
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-5 py-3">Title & Author</th>
                    <th className="px-4 py-3">ISBN</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Shelf</th>
                    <th className="px-4 py-3 text-right">Copies</th>
                    <th className="px-4 py-3">Availability</th>
                    {isLibrarian ? <th className="px-5 py-3 text-right">Actions</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBooks.map((book) => {
                    const isAvailable = book.available_copies > 0;
                    const issuedOut =
                      (activeLoansByBook.get(book.id) ?? 0) > 0 ||
                      book.available_copies < book.total_copies;

                    return (
                      <tr key={book.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">{book.title}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{book.author}</p>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                          {book.isbn}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700">{book.category}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                          {book.shelf_location || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {book.available_copies} / {book.total_copies}
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`text-xs font-semibold ${
                              isAvailable ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {isAvailable ? 'Available' : 'All Issued'}
                          </span>
                        </td>
                        {isLibrarian ? (
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(book)}
                                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                aria-label={`Edit ${book.title}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (issuedOut) {
                                    showToast(
                                      'error',
                                      'Cannot delete book',
                                      `"${book.title}" has copies currently issued out.`
                                    );
                                    return;
                                  }
                                  setDeletingBook(book);
                                }}
                                className={`rounded-md p-1.5 transition-colors ${
                                  issuedOut
                                    ? 'cursor-not-allowed text-slate-300'
                                    : 'text-slate-500 hover:bg-red-50 hover:text-red-700'
                                }`}
                                aria-label={`Delete ${book.title}`}
                                title={
                                  issuedOut
                                    ? 'Cannot delete while copies are issued out'
                                    : 'Delete book'
                                }
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filteredBooks.map((book) => {
                const isAvailable = book.available_copies > 0;
                const issuedOut =
                  (activeLoansByBook.get(book.id) ?? 0) > 0 ||
                  book.available_copies < book.total_copies;

                return (
                  <div key={book.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{book.title}</p>
                        <p className="text-xs text-slate-500">
                          {book.author} · {book.category}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          isAvailable ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {isAvailable ? 'Available' : 'All Issued'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-mono">
                        ISBN {book.isbn} · Shelf {book.shelf_location || '—'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {book.available_copies}/{book.total_copies}
                      </span>
                    </div>
                    {isLibrarian ? (
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(book)}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (issuedOut) {
                              showToast(
                                'error',
                                'Cannot delete book',
                                `"${book.title}" has copies currently issued out.`
                              );
                              return;
                            }
                            setDeletingBook(book);
                          }}
                          className={`text-xs font-semibold ${
                            issuedOut ? 'text-slate-300' : 'text-red-700 hover:text-red-800'
                          }`}
                        >
                          Delete
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Book Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingBook ? 'Edit Book Details' : 'Add New Book'}
        subtitle="Enter catalog metadata and shelf copy counts."
      >
        <form onSubmit={handleSaveBook} className="space-y-4">
          {formError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {formError}
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-medium text-slate-700">Book title</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Clean Architecture"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Author</label>
              <input
                type="text"
                required
                value={form.author}
                onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
                placeholder="Robert C. Martin"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">ISBN</label>
              <input
                type="text"
                required
                value={form.isbn}
                onChange={(e) => setForm((f) => ({ ...f, isbn: e.target.value }))}
                placeholder="978-0134494166"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Category</label>
              <input
                type="text"
                required
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                placeholder="Computer Science"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Shelf location</label>
              <input
                type="text"
                value={form.shelf_location}
                onChange={(e) => setForm((f) => ({ ...f, shelf_location: e.target.value }))}
                placeholder="A-12"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Total copies</label>
              <input
                type="number"
                min={0}
                required
                value={form.total_copies}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((f) => ({
                    ...f,
                    total_copies: val,
                    available_copies: editingBook ? f.available_copies : val,
                  }));
                }}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Available copies</label>
              <input
                type="number"
                min={0}
                required
                value={form.available_copies}
                onChange={(e) => setForm((f) => ({ ...f, available_copies: e.target.value }))}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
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
              <span>{editingBook ? 'Save Changes' : 'Add Book'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deletingBook)}
        onClose={() => setDeletingBook(null)}
        title="Delete Book"
        maxWidthClass="max-w-md"
      >
        <p className="text-sm text-slate-600">
          Are you sure you want to delete{' '}
          <span className="font-semibold text-slate-900">"{deletingBook?.title}"</span> from your
          library catalog? This action cannot be undone.
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setDeletingBook(null)}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirmDelete}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>Delete Book</span>
          </button>
        </div>
      </Modal>
    </div>
  );
}
