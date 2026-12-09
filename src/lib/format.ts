export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const normalized = dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysIsoDate(days: number): string {
  const now = new Date();
  now.setDate(now.getDate() + days);
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalMidnight(dateStr: string): Date {
  const datePart = dateStr.slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getDaysDifferenceFromToday(dueDateStr: string): number {
  const today = parseLocalMidnight(getTodayIsoDate());
  const due = parseLocalMidnight(dueDateStr);
  const diffMs = due.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function getOverdueDays(dueDateStr: string, returnedAtStr?: string | null): number {
  const due = parseLocalMidnight(dueDateStr);
  const compareDate = returnedAtStr
    ? parseLocalMidnight(returnedAtStr)
    : parseLocalMidnight(getTodayIsoDate());
  const diffMs = compareDate.getTime() - due.getTime();
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

export function getLoanTimingStatus(
  dueDateStr: string,
  returnedAtStr?: string | null
): {
  label: string;
  tone: 'returned' | 'overdue' | 'due-soon' | 'active';
  overdueDays: number;
} {
  if (returnedAtStr) {
    return { label: 'Returned', tone: 'returned', overdueDays: 0 };
  }
  const delta = getDaysDifferenceFromToday(dueDateStr);
  if (delta < 0) {
    const overdueDays = Math.abs(delta);
    return {
      label: `${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} overdue`,
      tone: 'overdue',
      overdueDays,
    };
  }
  if (delta === 0) {
    return { label: 'Due today', tone: 'due-soon', overdueDays: 0 };
  }
  if (delta <= 3) {
    return {
      label: `Due in ${delta} ${delta === 1 ? 'day' : 'days'}`,
      tone: 'due-soon',
      overdueDays: 0,
    };
  }
  return {
    label: `Due in ${delta} days`,
    tone: 'active',
    overdueDays: 0,
  };
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value.trim()
  );
}

export function getErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return fallback;
}
