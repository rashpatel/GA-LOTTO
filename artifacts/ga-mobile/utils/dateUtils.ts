/**
 * Convert an ISO timestamp string to a local-time date string (YYYY-MM-DD).
 * Use this instead of iso.slice(0, 10) which gives UTC date, not local date.
 */
export function localDateStr(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Today's date as a local-time YYYY-MM-DD string.
 */
export function todayLocalDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
