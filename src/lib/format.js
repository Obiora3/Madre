// Date and money helpers. Dates from the database are plain "YYYY-MM-DD" strings
// (no time zone), so they are parsed as local dates to avoid off-by-one-day bugs.

const DAY = 86_400_000;

export function parseDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function today() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Whole days from today to the date (negative = in the past). */
export function daysFromToday(iso) {
  const date = parseDate(iso);
  return date ? Math.round((date - today()) / DAY) : null;
}

export function daysBetween(a, b) {
  return Math.round((b - a) / DAY);
}

export function formatDate(iso, { year } = {}) {
  const date = parseDate(iso);
  if (!date) return "";
  const showYear = year ?? date.getFullYear() !== new Date().getFullYear();
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(showYear && { year: "numeric" }) });
}

/** Label and tone for a due date: overdue, today/soon, or just the date. */
export function dueInfo(iso, done = false) {
  const days = daysFromToday(iso);
  if (days === null) return null;
  if (done) return { text: formatDate(iso), tone: "muted" };
  if (days < 0) return { text: days === -1 ? "Yesterday" : `${-days} days overdue`, tone: "overdue" };
  if (days === 0) return { text: "Today", tone: "soon" };
  if (days === 1) return { text: "Tomorrow", tone: "soon" };
  if (days < 7) return { text: parseDate(iso).toLocaleDateString(undefined, { weekday: "long" }), tone: "normal" };
  return { text: formatDate(iso), tone: "normal" };
}

export const dueToneClass = {
  overdue: "text-danger font-medium",
  soon: "text-amber-600 dark:text-amber-400 font-medium",
  normal: "text-ink",
  muted: "text-muted",
};

const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", notation: "compact", maximumFractionDigits: 1 });

export function formatMoney(amount) {
  return amount == null ? "" : naira.format(amount);
}

/** "just now", "5 min ago", "3 h ago", "Yesterday 14:05", or a date for older times. */
export function timeAgo(timestamp) {
  const then = new Date(timestamp);
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  const time = then.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const dayDiff = daysBetween(new Date(then.getFullYear(), then.getMonth(), then.getDate()), today());
  if (dayDiff === 0) return `${Math.floor(seconds / 3600)} h ago`;
  if (dayDiff === 1) return `Yesterday ${time}`;
  return `${formatDate(toISODate(then))}, ${time}`;
}

/** Heading for a day in a feed: "Today", "Yesterday", or "Mon 24 Nov". */
export function dayHeading(timestamp) {
  const then = new Date(timestamp);
  const dayDiff = daysBetween(new Date(then.getFullYear(), then.getMonth(), then.getDate()), today());
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  return then.toLocaleDateString(undefined, {
    weekday: "short", day: "numeric", month: "short",
    ...(then.getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
  });
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
