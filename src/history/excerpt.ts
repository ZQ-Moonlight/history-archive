import { fullDate, isValidDate, todayInChina, type Day, type RecordItem } from "./calendar.ts";

export interface Excerpt extends Pick<RecordItem, "id" | "revision" | "title" | "source" | "note" | "images" | "imageNotes" | "remind" | "removed"> {
    quote: string;
    author: string;
    url: string;
    date: string;
    tags: string[];
    highlights: string[];
    highlightStarts?: number[];
    createdAt: string;
    updatedAt: string;
}

export type ExtractedText = Pick<Excerpt, "title" | "author" | "date" | "quote" | "source" | "url">;
export type Gallery = Pick<RecordItem, "title" | "images" | "imageNotes" | "credits">;

export const clipLimits = { quote: 60000, title: 200, author: 100, source: 1000, note: 10000, url: 4096, tags: 16, tag: 32, marks: 40 };

export function clipDate(value: string): Day | undefined {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) return;
    const [year, month, day] = value.split("-").map(Number);
    const date = { year, month, day };
    return isValidDate(date) ? date : undefined;
}

export function sourceURL(value: string): URL | undefined {
    if (!/^https?:\/\/[^\s]+$/i.test(value) || value.length > clipLimits.url) return;
    try {
        const url = new URL(value);
        if (!url.username && !url.password && url.hostname) return url;
    } catch { /* An incomplete pasted address can be corrected before saving. */ }
}

// Only fetch public article paths on this host. Other links remain ordinary
// bookmarks. Never forward search parameters, credentials, or fragments.
export function libraryURL(value: string) {
    const url = sourceURL(value.trim());
    if (!url || !["www.marxists.org", "marxists.org"].includes(url.hostname) || url.port
        || !/^\/chinese\/(?:[\w-]+\/)+[\w.-]+\.html?$/i.test(url.pathname)
        || /\/index\.html?$/i.test(url.pathname)) return;
    return "https://www.marxists.org" + url.pathname;
}

export function splitTags(value: string) {
    return [...new Set(value.split(/[\s,，、;；#＃]+/u).filter(Boolean))];
}

export function suggestedTitle(quote: string, url: string, hasImage: boolean, caption = "") {
    const line = (quote || caption).split("\n")[0]?.trim();
    if (line) return [...line].length > 34 ? [...line].slice(0, 34).join("") + "…" : line;
    return sourceURL(url)?.hostname || (hasImage ? "图片摘录" : "文字摘录");
}

export function matchExcerpt(item: Excerpt, query: string) {
    if (!query.trim()) return true;
    const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu, "");
    const date = clipDate(item.date);
    const fields = [item.title, item.author, item.source, item.quote, item.note, item.url,
        item.date, date ? fullDate(date) : "", ...item.tags, ...Object.values(item.imageNotes ?? {})].map(normalize);
    return query.trim().split(/\s+/).every(term => fields.some(field => field.includes(normalize(term))));
}

export function citation(item: Excerpt, quote = item.quote) {
    const date = clipDate(item.date);
    const title = item.title.startsWith("《") ? item.title : "《" + item.title + "》";
    const credit = [item.author + title, date && fullDate(date), item.source].filter(Boolean).join("，");
    return [quote, "——" + credit, item.url].filter(Boolean).join("\n");
}

// Dated excerpts are projected onto the calendar. Never write a duplicate
// event or use the collection date as the historic date.
export function asEvent(item: Excerpt): RecordItem | undefined {
    const date = clipDate(item.date);
    if (!date) return;
    return {
        id: item.id, revision: item.revision, ...date, kind: "摘录", title: item.title,
        note: [item.highlights[0], item.quote, item.note].filter(Boolean).join("\n\n"),
        source: [item.author, item.source, item.tags.join(" "), item.url].filter(Boolean).join(" "),
        images: item.images, imageNotes: item.imageNotes, coverPosition: 0,
        remind: item.remind, removed: item.removed,
    };
}

export function creationDate(item: Excerpt) {
    return fullDate(todayInChina(new Date(item.createdAt)));
}

// Retain the precise occurrence when a phrase is repeated. Older clips only
// recorded the selected strings, so their first occurrence is the default.
export function markStart(quote: string, text: string, hint = 0) {
    if (quote.startsWith(text, hint)) return hint;
    const after = quote.indexOf(text, hint);
    const before = quote.lastIndexOf(text, hint);
    if (before < 0) return after;
    if (after < 0) return before;
    return hint - before < after - hint ? before : after;
}

export function markedText(quote: string, highlights: string[], starts: number[] = []) {
    const ranges: [number, number][] = [];
    for (const [index, mark] of highlights.entries()) {
        if (!mark) continue;
        const i = markStart(quote, mark, starts[index]);
        if (i >= 0) ranges.push([i, i + mark.length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const parts: { text: string; marked: boolean }[] = [];
    let end = 0;
    for (const [a, b] of ranges) {
        if (a > end) parts.push({ text: quote.slice(end, a), marked: false });
        if (b > end) parts.push({ text: quote.slice(Math.max(a, end), b), marked: true });
        end = Math.max(end, b);
    }
    if (end < quote.length) parts.push({ text: quote.slice(end), marked: false });
    return parts;
}
