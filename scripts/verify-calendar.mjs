import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("dist");
const base = (process.env.SITE_BASE ?? "/history-archive/").replace(/\/+$/, "");
const read = name => readFile(resolve(root, name), "utf8");
const html = await read("today/index.html");
const homepage = await read("index.html");
assert(homepage.includes('href="' + base + '/today/"'));
assert(html.includes('data-seed="' + base + '/calendar/"'));
for (const match of html.matchAll(/(?:src|href)="(\/[^"]*)"/g)) {
    assert(match[1].startsWith(base + "/"), match[1]);
}
const records = JSON.parse(await read("calendar/records.json"));
const files = new Set(["records.json"]);
const ids = new Set();
const fields = new Set("id revision year month day kind title note source remind removed coverPosition images references credits imageNotes".split(" "));
for (const item of records) {
    assert(!item.removed && item.kind !== "摘录" && !item.id.startsWith("clip-"));
    assert(Object.keys(item).every(key => fields.has(key)));
    assert(!ids.has(item.id) && item.images.length > 0);
    assert(new Date(Date.UTC(item.year ?? 2000, item.month - 1, item.day)).getUTCDate() === item.day);
    ids.add(item.id);
    for (const name of item.images) {
        assert(/^[a-z0-9-]+\.webp$/.test(name));
        if (name.startsWith("wiki-")) {
            const credit = item.credits?.[name];
            assert(credit?.caption && credit.author && credit.license && credit.url);
            assert.equal(new URL(credit.url).hostname, "commons.wikimedia.org");
        }
        if (files.has(name)) continue;
        for (const f of [name, "cards/" + name]) {
            const content = await readFile(resolve(root, "calendar", f));
            assert.equal(content.toString("ascii", 8, 12), "WEBP");
            assert(content.length > 90);
            for (let at = 12; at < content.length; ) {
                const type = content.toString("ascii", at, at + 4);
                assert(!["EXIF", "XMP ", "ICCP"].includes(type));
                const bytes = content.readUInt32LE(at + 4);
                at += bytes + (bytes % 2) + 8;
            }
            files.add(f);
        }
    }
}
for (let year = 1949; year <= 1978; year++) assert(records.some(r => r.year === year));
assert(ids.has("wiki-19660805"));
const inFolder = await readdir(resolve(root, "calendar"), {recursive: true});
assert.deepEqual(new Set(inFolder.map(path => path.replaceAll("\\", "/"))), new Set([...files, "cards"]));
for (const path of await readdir(root, {recursive:true})) {
    assert(!/(?:^|[\\/])(?:previous|backups|excerpts|\.history-calendar|\.env|\.dev\.vars)(?:[\\/]|$)|\.(zip|sql)$/i.test(path));
    if (/\.(?:html|js|css|json)$/.test(path)) {
        const txt = await read(path);
        assert(!/wxid_|[a-z]:\\(?:Users|Documents)|\.history-calendar|clip-[a-f0-9]{8}-[a-f0-9-]{27}|127\.0\.0\.1|localhost:4321/i.test(txt), path);
    }
}
console.log("Public build verified:", records.length, "records,", (files.size - 1) / 2, "images and thumbnails.");
