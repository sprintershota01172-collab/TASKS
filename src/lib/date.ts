// 日付は 'YYYY-MM-DD' の文字列で扱う(タイムゾーンのずれを避けるため、計算は UTC の正午基準)
export type ISODate = string;

const DAY = 86400000;
const WD = ['日', '月', '火', '水', '木', '金', '土'];

export function toDate(d: ISODate): Date {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd, 12));
}
export function fromDate(dt: Date): ISODate {
  return dt.toISOString().slice(0, 10);
}
export function today(): ISODate {
  const n = new Date();
  return fromParts(n.getFullYear(), n.getMonth() + 1, n.getDate());
}
export function fromParts(y: number, m: number, d: number): ISODate {
  return fromDate(new Date(Date.UTC(y, m - 1, d, 12)));
}
export function addDays(d: ISODate, n: number): ISODate {
  return fromDate(new Date(toDate(d).getTime() + n * DAY));
}
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toDate(a).getTime() - toDate(b).getTime()) / DAY);
}
export function weekday(d: ISODate): number {
  return toDate(d).getUTCDay();
}
export function weekdayLabel(d: ISODate): string {
  return WD[weekday(d)];
}
/** 月曜始まりの週の初日 */
export function startOfWeek(d: ISODate): ISODate {
  const w = weekday(d);
  return addDays(d, -((w + 6) % 7));
}
export function startOfMonth(d: ISODate): ISODate {
  return d.slice(0, 8) + '01';
}
export function addMonths(d: ISODate, n: number): ISODate {
  const dt = toDate(d);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate();
  return fromDate(new Date(Date.UTC(y, m, Math.min(dt.getUTCDate(), last), 12)));
}
export function endOfMonth(d: ISODate): ISODate {
  return addDays(addMonths(startOfMonth(d), 1), -1);
}
export function daysInRange(a: ISODate, b: ISODate): number {
  return diffDays(b, a) + 1;
}
export function minDate(a: ISODate, b: ISODate) { return a < b ? a : b; }
export function maxDate(a: ISODate, b: ISODate) { return a > b ? a : b; }
export function clampDate(d: ISODate, lo: ISODate, hi: ISODate) { return d < lo ? lo : d > hi ? hi : d; }

export function y(d: ISODate) { return Number(d.slice(0, 4)); }
export function m(d: ISODate) { return Number(d.slice(5, 7)); }
export function dd(d: ISODate) { return Number(d.slice(8, 10)); }

/** 12/15(火) */
export function fmtMD(d: ISODate, withWd = false): string {
  return `${m(d)}/${dd(d)}${withWd ? `(${weekdayLabel(d)})` : ''}`;
}
/** 12月15日(火) */
export function fmtLong(d: ISODate): string {
  return `${m(d)}月${dd(d)}日(${weekdayLabel(d)})`;
}
/** 今日 / 明日 / 昨日 / 3日後 / 2日前 / 12/20 */
export function fmtRelative(d: ISODate, base: ISODate = today()): string {
  const n = diffDays(d, base);
  if (n === 0) return '今日';
  if (n === 1) return '明日';
  if (n === -1) return '昨日';
  if (n > 1 && n <= 6) return `${n}日後`;
  if (n < -1 && n >= -6) return `${-n}日前`;
  return fmtMD(d);
}
export function fmtRange(a: ISODate, b: ISODate): string {
  if (a === b) return fmtMD(a);
  return `${fmtMD(a)} – ${fmtMD(b)}`;
}
/** 平日だけを数えた日数 */
export function isWeekend(d: ISODate) { const w = weekday(d); return w === 0 || w === 6; }
export function isValidISO(d: unknown): d is ISODate {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fromDate(toDate(d)) === d;
}
