export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const WEEKDAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function parseISO(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day);
}
export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
export function addDays(iso: string, n: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export const localToday = () => toISO(new Date());
export function weekdayIndex(iso: string): number {
  return (parseISO(iso).getDay() + 6) % 7; // Monday = 0
}
export function niceDate(iso: string, today?: string): string {
  if (today) {
    if (iso === today) return "Today";
    if (iso === addDays(today, -1)) return "Yesterday";
    if (iso === addDays(today, 1)) return "Tomorrow";
  }
  return parseISO(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
export function longDate(iso: string): string {
  return parseISO(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}
export function shortDate(iso: string): string {
  return parseISO(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
export function timeOf(isoDateTime: string): string {
  return new Date(isoDateTime).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
export function hhmm(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
export const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
