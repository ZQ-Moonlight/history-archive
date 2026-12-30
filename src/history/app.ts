import {
    type Day, type RecordItem, dayFromLink, fullDate, isoDate, matchesSearch, monthDay, monthGrid,
    nextDates, nextOccurrence, occursOn, sameDay, shiftDay, shiftMonth, todayInChina, upcoming, weekdays, weekIndex,
} from "./calendar";
import { setupEditor } from "./editor";
import { asEvent } from "./excerpt";
import { setupNotebook } from "./notebook";
import { setupReader } from "./reader";
import { cardURL, el, message, notice, request, seedRecords, setupDialogs } from "./ui";
import { api, signedIn, beginLogin, logout, restoreSession } from "./session";
import { setPhoto } from "./media";
import { setupBackup } from "./export";

async function start() {
    try { await restoreSession(); }
    catch { message(el("#auth-error"), "登录未完成，请重新登录。公开资料仍可阅读。"); }
    if (location.search === "?expired=1") {
        history.replaceState(null, "", location.pathname);
        message(el("#auth-error"), "登录已到期，请重新登录。");
    }
    const owner = signedIn();
    const signIn = el<HTMLButtonElement>("#sign-in");
    signIn.hidden = !api || owner;
    let destination = "";
    signIn.onclick = async () => {
        signIn.disabled = true;
        try {
            if (destination) history.replaceState(null, "", destination);
            await beginLogin();
        } catch {
            signIn.disabled = false;
            message(el("#auth-error"), "浏览器未能启动登录。请允许本网站使用会话存储后再试。");
        }
    };
    el("#sign-out").onclick = logout;
    if (owner) {
        el<HTMLOptionElement>("option[data-owner]").disabled = false;
        setupBackup();
    }

    let today = todayInChina();
    let selected = today;
    let events: RecordItem[] = [];
    let datedExcerpts: RecordItem[] = [];
    const allRecords = () => events.concat(datedExcerpts);
    type View = "calendar" | "archive" | "excerpts";
    let page: View = "calendar";
    let removed = false;

    const days = el("#days");
    const search = el<HTMLInputElement>("#search");
    const filter = el<HTMLSelectElement>("#filter");
    const collection = el<HTMLSelectElement>("#collection");
    const order = el<HTMLSelectElement>("#order");
    const picker = el("#month-picker");
    const jumpYear = el<HTMLInputElement>("#jump-year");
    const detail = el<HTMLDialogElement>("#detail");
    const entryTemplate = el<HTMLTemplateElement>("#entry-template");

    setupDialogs();
    const openEditor = owner ? setupEditor(saved) : () => {};
    const reader = setupReader({
        edit: record => openEditor(selected, record),
        restored: saved,
        locate(record, occurrence) {
            if (occurrence) selected = occurrence;
            else selectOccurrence(record);
            showPage("calendar");
            el<HTMLButtonElement>(".day.selected").focus({ preventScroll: true });
            el(".calendar").scrollIntoView({ block: "nearest" });
        },
    });
    const notebook = owner ? setupNotebook(reader.openGallery, items => {
        datedExcerpts = items.map(asEvent).filter(item => item !== undefined);
    }) : undefined;
    let loadId = 0;

    function openRecord(item: RecordItem, date?: Day) {
        if (item.kind === "摘录") location.hash = "#excerpt=" + item.id;
        else reader.open(item, date);
    }

    function selectOccurrence(record: RecordItem) {
        if (occursOn(record, selected)) return;
        if (occursOn(record, today)) selected = today;
        else {
            const dates = monthGrid({ year: selected.year, month: record.month, day: 1 });
            selected = dates.find(date => occursOn(record, date)) ?? nextOccurrence(record, today);
        }
    }

    function saved(item: RecordItem) {
        loadId++;
        const isNew = !events.some(record => record.id === item.id);
        const restored = events.some(record => record.id === item.id && record.removed);
        events = [...events.filter(record => record.id !== item.id), item];
        if (item.removed || restored) {
            detail.close();
            notice(restored ? "史料已恢复" : "已移入回收站，可在全部史料里恢复");
        } else {
            if (page === "archive" && isNew) {
                search.value = filter.value = collection.value = "";
                order.value = "calendar";
                removed = false;
            }
            selectOccurrence(item);
            if (detail.open) reader.open(item);
            else notice("已公开保存 · " + monthDay(item));
        }
        render();
    }

    function showPage(next: View) {
        page = next;
        removed = false;
        setPicker(false);
        el("#calendar-view").hidden = page !== "calendar";
        el("#archive-view").hidden = page !== "archive";
        const clips = page === "excerpts";
        el("#excerpt-view").hidden = el("#clip-create").hidden = !clips;
        el("#create").hidden = clips;
        document.body.classList.toggle("show-excerpts", clips);
        const title = clips ? "文艺摘录" : "历史上的今天";
        el("#page-title").textContent = title;
        document.title = title + " · 近现代史资料库";
        document.querySelectorAll("nav a").forEach(link => {
            if (link.getAttribute("href") === "#" + page) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
        });
        if (clips) {
            renderDate();
            notebook?.enter(location.hash);
        } else render();
    }

    function updateLink(hash: string) {
        if (location.hash !== hash) history.replaceState(null, "", hash);
    }

    function renderDate() {
        const time = el<HTMLTimeElement>("#today");
        time.textContent = fullDate(today);
        time.dateTime = isoDate(today);
        el("#weekday").textContent = "星期" + weekdays[weekIndex(today)];
        const lunar = el("#lunar");
        try {
            const calendar = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
                timeZone: "Asia/Shanghai", month: "long", day: "numeric",
            });
            const parts = calendar.formatToParts(new Date());
            const month = parts.find(p => p.type === "month")!.value;
            const n = Number(parts.find(p => p.type === "day")!.value);
            const digit = "一二三四五六七八九十"[(n - 1) % 10];
            const day = n === 20 ? "二十" : n === 30 ? "三十" : ["初", "十", "廿"][Math.floor((n - 1) / 10)] + digit;
            lunar.textContent = "农历" + month + day;
            lunar.hidden = !digit || calendar.resolvedOptions().calendar !== "chinese";
        } catch {
            lunar.hidden = true;
        }
    }

    function renderMonth() {
        const { year, month } = selected;
        el("#month-label").textContent = `${year} 年 ${month} 月`;
        const current = allRecords().filter(record => !record.removed);
        const onDay = current.filter(item => occursOn(item, selected)).sort((a, b) => (a.year ?? 10000) - (b.year ?? 10000));
        const isToday = sameDay(today, selected);
        // An annual bookmark such as #date=08-05 should stay annual after opening it.
        const linked = dayFromLink(location.hash, today);
        if (!linked || !sameDay(linked, selected)) updateLink(isToday ? "#calendar" : "#date=" + isoDate(selected));
        const note = el("#day-note");
        note.textContent = (isToday ? "今天" : monthDay(selected)) + (onDay.length ? `有 ${onDay.length} 条史料` : "暂无史料");
        const cells = monthGrid(selected).map(date => {
            const button = document.createElement("button");
            const events = current.filter(record => occursOn(record, date));
            const chosen = sameDay(date, selected);
            button.className = "day";
            const outside = date.month !== month;
            button.classList.toggle("outside", outside);
            button.classList.toggle("selected", chosen);
            button.classList.toggle("marked", events.length > 0);
            button.tabIndex = chosen ? 0 : -1;
            button.disabled = date.year < 1000 || date.year > 9999;
            button.dataset.date = isoDate(date);
            button.setAttribute("aria-pressed", String(chosen));
            button.setAttribute("aria-label", [fullDate(date), ...events.map(item => item.title)].join("，"));
            if (sameDay(date, today)) button.setAttribute("aria-current", "date");
            const number = document.createElement("span");
            number.textContent = outside && (events.length || date.day === 1) ? `${date.month}/${date.day}` : String(date.day);
            button.append(number);
            if (events.length) {
                button.title = events.map(item => item.title).join("、");
                const star = document.createElement("i");
                star.textContent = "★";
                star.setAttribute("aria-hidden", "true");
                button.append(star);
            }
            button.onclick = () => {
                choose(date, true);
                if (events.length === 1) openRecord(events[0], date);
                else if (events.length > 1) el("#on-day").scrollIntoView({ block: "nearest" });
            };
            return button;
        });
        days.replaceChildren(...cells);
        el("#on-day").hidden = !onDay.length;
        el("#day-heading").textContent = isToday ? "今日史料" : monthDay(selected) + "的史料";
        const next = upcoming(current, today);
        el("#day-entries").replaceChildren(...onDay.map(item => {
            const upcomingDate = next.find(({ record }) => record === item);
            return entry(item, selected, upcomingDate && sameDay(upcomingDate.date, selected) ? upcomingDate.days : undefined);
        }));

        const upcomingItems = next.filter(({ date }) => !sameDay(date, selected));
        const visible = nextDates(upcomingItems);
        el("#more").hidden = upcomingItems.length === visible.length;
        el("#upcoming").replaceChildren(...visible.map(({ record, date, days }) => entry(record, date, days, true)));
        el("#soon-empty").hidden = !!upcomingItems.length;
        el("#forthcoming").hidden = !!onDay.length && !upcomingItems.length;
    }

    function entry(record: RecordItem, date?: Day, daysLeft?: number, abbreviated = false) {
        const row = entryTemplate.content.firstElementChild!.cloneNode(true) as HTMLButtonElement;
        const img = el<HTMLImageElement>("img", row);
        const monogram = el(".monogram", row);
        function noPicture() {
            img.hidden = true;
            monogram.hidden = false;
            monogram.textContent = record.kind;
        }
        if (record.images.length) {
            img.onerror = noPicture;
            img.decoding = "async";
            setPhoto(img, cardURL(record.images[0]));
            img.style.objectPosition = `50% ${record.coverPosition}%`;
        } else noPicture();
        el(".entry-date", row).textContent = abbreviated && date ? monthDay(date) : fullDate(record) + (record.year ? "" : " · 年份待考");
        el(".entry-kind", row).textContent = record.kind;
        el(".entry-title", row).textContent = record.title;
        const caption = el(".entry-caption", row);
        caption.textContent = record.note.split("\n")[0] || record.source || "";
        caption.hidden = !caption.textContent;
        const countdown = el(".countdown", row);
        countdown.hidden = daysLeft === undefined;
        if (daysLeft !== undefined) {
            el("b", countdown).textContent = String(daysLeft);
            countdown.title = fullDate(date!);
        }
        row.onclick = () => openRecord(record, date);
        return row;
    }

    function renderIndex() {
        const query = search.value.trim();
        const byAnniversary = !removed && order.value === "upcoming";
        updateLink(byAnniversary ? "#upcoming" : "#archive");
        const list = allRecords().filter(record => {
            if (record.removed !== removed || (filter.value && record.kind !== filter.value)) return false;
            const origin = record.id.startsWith("wiki-") ? "wiki" : "own";
            return (!collection.value || collection.value === origin) && matchesSearch(record, query);
        });
        const rank = (item: RecordItem) => {
            const y = item.year ?? 10000;
            const md = item.month * 100 + item.day;
            return order.value === "history" ? y * 10000 + md : md * 10001 + y;
        };
        const rows = byAnniversary
            ? upcoming(list, today).map(({ record, date, days }) => entry(record, date, days))
            : list.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, "zh-CN")).map(item => entry(item));
        el("#all-heading").textContent = removed ? "回收站" : byAnniversary ? "即将到来" : "全部史料";
        el("#count").textContent = `共 ${rows.length} 条`;
        el("#results").classList.toggle("by-anniversary", byAnniversary);
        el("#trash").setAttribute("aria-pressed", String(removed));
        el("#trash span").textContent = removed ? "返回全部史料" : "回收站";
        el("#results").replaceChildren(...rows);
        el("#no-results").hidden = !!rows.length;
        el("#no-results").textContent = query || filter.value || collection.value ? "没有找到匹配的史料。" :
            removed ? "回收站是空的。" : byAnniversary ? "暂时没有即将到来的纪念日。" : "还没有记录，点击「添加史料」收藏第一条。";
    }

    function render() {
        renderDate();
        if (page === "archive") renderIndex();
        else if (page === "excerpts") notebook?.render();
        else renderMonth();
    }

    function choose(date: Day, focus = false) {
        if (date.year < 1000 || date.year > 9999) return;
        selected = date;
        setPicker(false);
        renderMonth();
        if (focus) el(".day.selected").focus({ preventScroll: true });
    }

    function setPicker(open: boolean) {
        picker.hidden = !open;
        el("#month-switch").setAttribute("aria-expanded", String(open));
        el(".calendar-page").inert = open;
        if (open) {
            jumpYear.value = String(selected.year);
            updatePicker();
            jumpYear.select();
        }
    }
    function updatePicker() {
        const year = jumpYear.valueAsNumber;
        picker.querySelectorAll<HTMLButtonElement>("[data-month]").forEach(button => {
            const month = Number(button.dataset.month);
            button.disabled = !Number.isInteger(year) || year < 1000 || year > 9999;
            button.classList.toggle("active", year === selected.year && month === selected.month);
            button.classList.toggle("has-items", allRecords().some(record =>
                !record.removed && record.month === month && (record.year ?? 0) <= year
                && (record.day !== 29 || month !== 2 || new Date(Date.UTC(year, 2, 0)).getUTCDate() === 29)));
        });
    }

    el("#month-switch").onclick = () => setPicker(picker.hidden);
    jumpYear.oninput = updatePicker;
    for (const [id, delta] of [["#year-back", -1], ["#year-next", 1]] as const) {
        el(id).onclick = () => {
            jumpYear.value = String(Math.max(1000, Math.min(9999, (jumpYear.valueAsNumber || selected.year) + delta)));
            updatePicker();
        };
    }
    picker.querySelectorAll<HTMLButtonElement>("[data-month]").forEach(button => {
        button.onclick = () => {
            const months = (jumpYear.valueAsNumber - selected.year) * 12 + Number(button.dataset.month) - selected.month;
            choose(shiftMonth(selected, months), true);
        };
    });
    document.addEventListener("click", event => {
        if (!picker.hidden && !(event.target as Element).closest(".calendar")) setPicker(false);
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !picker.hidden) {
            setPicker(false);
            el("#month-switch").focus();
        }
    });
    el("#previous").onclick = () => choose(shiftMonth(selected, -1));
    el("#next").onclick = () => choose(shiftMonth(selected, 1));
    el("#return-today").onclick = () => {
        updateLink("#calendar");
        choose(today, true);
    };
    days.onkeydown = event => {
        const deltas: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        if (Object.hasOwn(deltas, event.key)) {
            event.preventDefault();
            choose(shiftDay(selected, deltas[event.key]), true);
        } else if (event.key === "PageUp" || event.key === "PageDown") {
            event.preventDefault();
            choose(shiftMonth(selected, event.key === "PageUp" ? -1 : 1), true);
        }
    };

    el("#create").onclick = () => openEditor(page === "archive" ? today : selected);
    el("#add-to-day").onclick = () => openEditor(selected);
    el("#more").onclick = () => { location.hash = "#upcoming"; };
    el("#trash").onclick = () => {
        removed = !removed;
        search.value = filter.value = collection.value = "";
        if (order.value === "upcoming") order.value = "calendar";
        renderIndex();
    };
    search.oninput = collection.onchange = filter.onchange = order.onchange = renderIndex;
    function followLink() {
        const hash = location.hash;
        if (hash === "#excerpts" || hash.startsWith("#excerpt=") || hash === "#clip" || hash.startsWith("#clip?")) {
            if (!owner) {
                destination = hash;
                history.replaceState(null, "", "#calendar");
                showPage("calendar");
                message(el("#auth-error"), api ? "文艺摘录仅站长可见，请先登录。" : "当前仅开放公开史料。");
                return;
            }
            showPage("excerpts");
            window.scrollTo(0, 0);
            return;
        }
        const isUpcoming = hash === "#upcoming";
        if (isUpcoming) {
            search.value = filter.value = collection.value = "";
            order.value = "upcoming";
        } else if (order.value === "upcoming") order.value = "calendar";
        if (hash.startsWith("#date=")) selected = dayFromLink(hash, today) ?? today;
        showPage(isUpcoming || hash === "#archive" ? "archive" : "calendar");
        if (isUpcoming) {
            el("#archive-view").scrollIntoView({ block: "start" });
            el("#all-heading").focus({ preventScroll: true });
        }
    }
    window.addEventListener("hashchange", followLink);
    el('nav a[href="#archive"]').onclick = () => {
        if (page === "archive" && (removed || order.value === "upcoming")) {
            order.value = "calendar";
            showPage("archive");
        }
    };

    function checkDate() {
        const next = todayInChina();
        if (sameDay(today, next)) return;
        selected = dayFromLink(location.hash, next) ?? (sameDay(selected, today) ? next : selected);
        today = next;
        render();
        reader.refresh();
    }

    async function load() {
        const seq = ++loadId;
        el("#load-error").hidden = true;
        if (!events.length) {
            try {
                const initial = await seedRecords();
                if (seq !== loadId) return;
                events = initial;
                if (page !== "excerpts") render();
            } catch { /* Report the error if the retry also fails below. */ }
        }
        const [historyData, excerpts] = await Promise.allSettled([request<RecordItem[]>(), notebook?.load()]);
        if (seq !== loadId) return;
        if (historyData.status === "fulfilled") events = historyData.value;
        if (page !== "excerpts") render();
        const errors = [historyData, excerpts].flatMap(result => result.status === "rejected" ? [result.reason.message] : []);
        if (owner) el("#sync-state").textContent = errors.length ? "同步未完成" : "站长 · 已同步";
        if (errors.length) {
            el("#load-error span").textContent = [...new Set(errors)].join(" ");
            el("#load-error").hidden = false;
        }
    }

    followLink();
    el("#retry").onclick = load;
    void load();
    window.setInterval(checkDate, 30_000);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            checkDate();
            if (!document.querySelector("dialog[open]")) void load();
        }
    });
}
void start();
