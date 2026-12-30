export interface Day {
    year: number;
    month: number;
    day: number;
}

export interface HistoricalDate extends Omit<Day, "year"> {
    year: number | null;
}

export interface Reference {
    label: string;
    url: string;
}

export interface ImageCredit {
    caption: string;
    author: string;
    license: string;
    url: string;
    licenseUrl?: string;
    preview?: boolean;
}

export interface RecordItem extends HistoricalDate {
    id: string;
    revision: number;
    title: string;
    kind: string;
    note: string;
    source: string;
    references?: Reference[];
    images: string[];
    imageNotes?: Record<string, string>;
    credits?: Record<string, ImageCredit>;
    coverPosition: number;
    remind: boolean;
    removed: boolean;
}

export const limits = { images: 12, fileMB: 20, batchMB: 50, imageNote: 300 };
export const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
export const kinds = ["事件", "书信", "报刊", "照片", "文献", "其他"];

const dayMs = 86_400_000;
const beijing = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "numeric", day: "numeric",
});

export function todayInChina(now = new Date()): Day {
    const parts = Object.fromEntries(beijing.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
    return { year: parts.year, month: parts.month, day: parts.day };
}

export const pad = (n: number) => String(n).padStart(2, "0");
export const monthDay = (date: HistoricalDate) => `${date.month}月${date.day}日`;
export const fullDate = (date: HistoricalDate) => (date.year ? `${date.year}年` : "") + monthDay(date);
export const isoDate = (date: Day) => `${date.year}-${pad(date.month)}-${pad(date.day)}`;
export const sameDay = (a: Day, b: Day) => a.year === b.year && a.month === b.month && a.day === b.day;
export const occursOn = (event: HistoricalDate, date: Day) =>
    event.month === date.month && event.day === date.day && (!event.year || event.year <= date.year);

// Civil days are mapped to UTC midnights for arithmetic only. No time-of-day,
// DST, or historic changes to China's UTC offset can shift the count.
const serial = ({ year, month, day }: Day) => Date.UTC(year, month - 1, day) / dayMs;
export const distance = (from: Day, to: Day) => serial(to) - serial(from);
export const weekIndex = (date: Day) => (new Date(serial(date) * dayMs).getUTCDay() + 6) % 7;
export const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function isValidDate({ year, month, day }: HistoricalDate) {
    return (year === null || (Number.isInteger(year) && year >= 1000 && year <= 9999))
        && Number.isInteger(month) && month >= 1 && month <= 12
        && Number.isInteger(day) && day >= 1 && day <= daysInMonth(year ?? 2000, month);
}

export function shiftDay(date: Day, days: number): Day {
    const next = new Date((serial(date) + days) * dayMs);
    return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

export function shiftMonth(date: Day, months: number): Day {
    const first = new Date(Date.UTC(date.year, date.month - 1 + months, 1));
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth() + 1;
    return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

export function monthGrid(date: Day) {
    const first = { ...date, day: 1 };
    const start = shiftDay(first, -weekIndex(first));
    return Array.from({ length: 42 }, (_, i) => shiftDay(start, i));
}

export function elapsed(event: HistoricalDate, today: Day) {
    if (event.year === null) return null;
    const days = distance({ ...event, year: event.year }, today);
    if (days < 0) return null;
    // A leap-day's full year completes on March 1 in non-leap years.
    const beforeAnniversary = today.month < event.month || (today.month === event.month && today.day < event.day);
    return { days, years: today.year - event.year - Number(beforeAnniversary) };
}

// Only return actual calendar dates. A 29 February record skips common years,
// including non-leap centuries. Today is listed separately from future days.
export function nextOccurrence(event: HistoricalDate, today: Day): Day {
    if (!isValidDate(event)) throw new RangeError("无效的史料日期");
    const next = { year: Math.max(event.year ?? today.year, today.year), month: event.month, day: event.day };
    while (!isValidDate(next) || distance(today, next) <= 0) {
        if (++next.year > 9999) throw new RangeError("超出可查询的年份");
    }
    return next;
}

// Date links may name a fixed calendar day or just the annual month/day.
export function dayFromLink(hash: string, today: Day): Day | undefined {
    const parts = /^#date=(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(hash);
    if (!parts) return;
    const date = { year: parts[1] ? Number(parts[1]) : today.year, month: Number(parts[2]), day: Number(parts[3]) };
    if (isValidDate(date)) return date;
    if (!parts[1] && date.month === 2 && date.day === 29) return nextOccurrence({ ...date, year: null }, today);
}

export function upcoming(records: RecordItem[], today: Day) {
    return records.filter(record => record.remind && !record.removed && !occursOn(record, today))
        .map(record => {
            const date = nextOccurrence(record, today);
            return { record, date, days: distance(today, date) };
        })
        .sort((a, b) => a.days - b.days || (a.record.year ?? Infinity) - (b.record.year ?? Infinity)
            || a.record.title.localeCompare(b.record.title, "zh-CN"));
}

/** Count distinct calendar dates, keeping every entry for a shared anniversary. */
export function nextDates(items: ReturnType<typeof upcoming>, limit = 3) {
    const dates = new Set<number>();
    return items.filter(({ days }) => {
        if (dates.has(days)) return true;
        if (dates.size >= limit) return false;
        dates.add(days);
        return true;
    });
}

/** Accept pasted titles and dates even when punctuation or padding differs. */
export function matchesSearch(record: RecordItem, query: string) {
    const normalize = (s: string) => s.normalize("NFKC").toLowerCase()
        .replace(/[\s\p{P}]+/gu, "");
    const terms = query.normalize("NFKC").trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const { year, month, day } = record;
    const date = (year ?? "") + pad(month) + pad(day);
    const fields = [
        record.title, record.note, record.source, record.kind, fullDate(record), date,
        ...(record.references ?? []).map(ref => ref.label),
        ...Object.values(record.imageNotes ?? {}),
        ...Object.values(record.credits ?? {}).map(credit => credit.caption),
    ].map(normalize);
    return terms.every(term => {
        const parts = /^(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})日?$/.exec(term);
        if (parts) return (!parts[1] || Number(parts[1]) === year) && Number(parts[2]) === month && Number(parts[3]) === day;
        const keyword = normalize(term);
        return fields.some(field => field.includes(keyword));
    });
}
