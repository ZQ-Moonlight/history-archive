import { elapsed, fullDate, pad, todayInChina } from "./calendar";
import { citation, clipDate, clipLimits, creationDate, markedText, matchExcerpt, sourceURL, type Excerpt, type Gallery } from "./excerpt";
import { saveClip, setupClipEditor } from "./clipEditor";
import { cardURL, el, message, notice, request } from "./ui";
import { setPhoto } from "./media";

// A user-initiated bookmark passes only the selected text and the public page
// reference to an unsaved form. A URL fragment never goes to the server.
export function bookmarkURL(local: string) {
    const code = "(()=>{if(!/^https?:$/.test(location.protocol))return;" +
        "const p=new URLSearchParams({url:location.origin+location.pathname," +
        "title:document.title,text:String(window.getSelection()||'')});" +
        "window.open(" + JSON.stringify(local + "#clip?") + "+p.toString(),'_blank','noopener,noreferrer')})()";
    return "javascript:" + encodeURIComponent(code);
}

export function setupNotebook(openGallery: (item: Gallery, index: number) => void, changed: (items: Excerpt[]) => void) {
    const view = el("#excerpt-view");
    const index = el("#clip-list");
    const search = el<HTMLInputElement>("#clip-search");
    const trash = el("#clip-trash");
    const editorDialog = el<HTMLDialogElement>("#clip-editor");
    const reader = el("#clip-reader");
    const gallery = el("#clip-gallery");
    const body = el("#clip-prose");
    const tools = el("#clip-selection");
    const empty = el("#clip-empty");
    const err = el("#clip-reader-error");
    let items: Excerpt[] = [];
    let selectedId = "";
    let removed = false;
    let topic = "";
    let active: Excerpt | undefined;
    let loaded = false;
    let version = 0;
    const editor = setupClipEditor(() => items, saved);

    const bookmark = el<HTMLAnchorElement>("#clip-bookmark");
    bookmark.href = bookmarkURL(location.origin + location.pathname);
    bookmark.onclick = event => { event.preventDefault(); notice("将「摘到日历」拖到浏览器书签栏，在原网页点击使用。"); };
    const isMobile = () => matchMedia("(max-width: 800px)").matches;
    const expand = el("#clip-index-toggle");
    function expandIndex(open: boolean) {
        expand.setAttribute("aria-expanded", String(open));
        el("span", expand).textContent = open ? "收起" : "展开";
        el(".clip-index").classList.toggle("expanded", open);
    }
    expand.onclick = () => expandIndex(expand.getAttribute("aria-expanded") !== "true");

    function showText(item: Excerpt) {
        const paragraphs = document.createDocumentFragment();
        let paragraph = document.createElement("p");
        let offset = 0;
        paragraph.dataset.start = "0";
        for (const part of markedText(item.quote, item.highlights, item.highlightStarts)) {
            for (const text of part.text.split(/(\n{2,})/)) {
                if (!text) continue;
                offset += text.length;
                if (text.startsWith("\n\n")) {
                    paragraphs.append(paragraph);
                    paragraph = document.createElement("p");
                    paragraph.dataset.start = String(offset);
                } else if (part.marked) {
                    const mark = document.createElement("mark");
                    mark.textContent = text;
                    paragraph.append(mark);
                } else paragraph.append(text);
            }
        }
        paragraphs.append(paragraph);
        body.replaceChildren(paragraphs);
    }

    // Map a DOM selection back to the stored text, including blank lines
    // between paragraphs. Never use a whole-page selection as a citation.
    function quoteOffset(node: Node, offset: number) {
        if (node === body) return Number(body.children[offset]?.getAttribute("data-start") ?? active?.quote.length);
        const paragraph = (node instanceof Element ? node : node.parentElement)?.closest("p");
        if (!paragraph) return NaN;
        const prefix = document.createRange();
        prefix.selectNodeContents(paragraph);
        prefix.setEnd(node, offset);
        return Number(paragraph.dataset.start) + prefix.toString().length;
    }
    function selectedText() {
        const selection = window.getSelection();
        if (!active || view.hidden || editorDialog.open || !selection?.rangeCount || selection.isCollapsed
            || !body.contains(selection.anchorNode) || !body.contains(selection.focusNode)) return;
        const range = selection.getRangeAt(0);
        const begin = quoteOffset(range.startContainer, range.startOffset);
        const end = quoteOffset(range.endContainer, range.endOffset);
        const raw = active.quote.slice(begin, end);
        const text = raw.trim();
        if (!text) return;
        return { text, start: begin + raw.length - raw.trimStart().length, range };
    }
    function selectionTools() {
        const selected = selectedText();
        tools.hidden = !selected;
        if (!selected) return;
        el("#clip-highlight").hidden = !!active?.removed;
        const rect = selected.range.getBoundingClientRect();
        const x = Math.min(window.innerWidth - tools.offsetWidth - 12,
            Math.max(12, rect.left + (rect.width - tools.offsetWidth) / 2));
        const top = rect.top > tools.offsetHeight + 12 ? rect.top - tools.offsetHeight - 7 : rect.bottom + 7;
        tools.style.left = x + "px";
        tools.style.top = Math.min(top, window.innerHeight - tools.offsetHeight - 12) + "px";
    }
    document.addEventListener("selectionchange", selectionTools);
    window.addEventListener("scroll", () => { tools.hidden = true; }, { passive: true });
    window.addEventListener("resize", () => { tools.hidden = true; });
    tools.onmousedown = event => event.preventDefault();
    el("#clip-highlight").onclick = () => {
        const mark = selectedText();
        if (active && mark && !active.removed) {
            tools.hidden = true;
            window.getSelection()?.removeAllRanges();
            editor.open(active, { mark });
        }
    };

    function showItem(item: Excerpt | undefined) {
        tools.hidden = true;
        active = item;
        reader.hidden = !item;
        empty.hidden = !!item || removed || !!search.value || !!topic || !loaded;
        el("#clip-page").hidden = !item && empty.hidden;
        if (!item) return;
        const date = clipDate(item.date);
        const link = el<HTMLAnchorElement>("#clip-by-date");
        const passed = date && elapsed(date, todayInChina());
        el("#clip-by-author").textContent = item.author || "";
        link.hidden = !date || item.removed;
        if (date) {
            el("span", link).textContent = fullDate(date);
            link.href = "#date=" + pad(date.month) + "-" + pad(date.day);
        }
        const time = el("#clip-years");
        time.textContent = passed ? "距今 " + passed.years + " 年 · " + passed.days.toLocaleString("zh-CN") + " 天" : "";
        el("#clip-heading").textContent = item.title;
        el("#clip-topics").replaceChildren(...item.tags.map(tag => topicButton(tag)));
        body.hidden = !item.quote;
        showText(item);
        gallery.classList.toggle("image-first", !item.quote);
        gallery.replaceChildren(...item.images.map((name, index) => {
            const button = document.createElement("button");
            button.type = "button";
            const img = document.createElement("img");
            setPhoto(img, cardURL(name));
            img.alt = item.imageNotes?.[name] || item.title + " 第 " + (index + 1) + " 张";
            const label = document.createElement("span");
            label.textContent = item.imageNotes?.[name] || "查看大图 " + (index + 1);
            button.setAttribute("aria-label", "查看大图 " + (index + 1) + (item.imageNotes?.[name] ? " · " + label.textContent : ""));
            button.append(img, label);
            button.onclick = () => openGallery(item, index);
            return button;
        }));
        el("#clip-source").textContent = item.source;
        const sourceLink = el<HTMLAnchorElement>("#clip-link");
        sourceLink.hidden = !item.url;
        sourceLink.href = item.url || "#";
        sourceLink.title = item.url;
        el(".clip-provenance").hidden = !item.url && !item.source;
        el("#clip-thoughts").hidden = !item.note;
        el("#clip-thoughts p").textContent = item.note;
        el("#clip-collected").textContent = "收录于 " + creationDate(item);
        el("#clip-edit").hidden = el("#clip-note-action").hidden = item.removed;
        el("#clip-restore").hidden = !item.removed;
        el("#clip-copy").hidden = !item.quote;
        el("#clip-note-action span").textContent = item.note ? "修改笔记" : "写笔记";
        message(err);
    }

    function topicButton(tag: string) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = tag || "全部";
        button.setAttribute("aria-pressed", String(tag === topic));
        button.onclick = () => {
            topic = tag === topic ? "" : tag;
            expandIndex(true);
            render(true);
        };
        return button;
    }

    function row(item: Excerpt) {
        const button = document.createElement("button");
        button.className = "clip-row";
        if (item.id === selectedId) button.setAttribute("aria-current", "true");
        const head = document.createElement("strong");
        head.textContent = item.title;
        const meta = document.createElement("span");
        const date = clipDate(item.date);
        meta.textContent = [item.author, date ? fullDate(date) : "收于 " + creationDate(item)].filter(Boolean).join(" · ");
        if (!item.quote && item.images.length) {
            const thumbnail = document.createElement("img");
            thumbnail.alt = "";
            thumbnail.loading = "lazy";
            setPhoto(thumbnail, cardURL(item.images[0]));
            button.append(thumbnail);
        }
        button.append(meta, head);
        button.onclick = () => {
            selectedId = item.id;
            expandIndex(false);
            render(true);
            if (isMobile()) el("#clip-page").scrollIntoView({ block: "start" });
        };
        return button;
    }

    function setHash() {
        const hash = selectedId ? "#excerpt=" + selectedId : "#excerpts";
        if (!view.hidden && location.hash !== hash) history.replaceState(null, "", hash);
    }
    function render(sync = false) {
        if (view.hidden) return;
        editor.showDuplicate();
        const collection = items.filter(item => item.removed === removed);
        const allTags = [...new Set(collection.flatMap(item => item.tags))];
        if (!allTags.includes(topic)) topic = "";
        const visible = collection.filter(item => (!topic || item.tags.includes(topic)) && matchExcerpt(item, search.value));
        const current = visible.find(item => item.id === selectedId) ?? visible[0];
        if (loaded) selectedId = current?.id ?? "";
        trash.setAttribute("aria-pressed", String(removed));
        el("span", trash).textContent = removed ? "返回摘录" : "回收站";
        el("#clip-index-title").textContent = removed ? "回收站" : "摘录目录";
        el("#clip-count").textContent = visible.length + " 则";
        el("#clip-tags").replaceChildren(...(allTags.length ? ["", ...allTags].map(topicButton) : []));
        const offset = index.scrollTop;
        index.replaceChildren(...visible.map(row));
        index.scrollTop = offset;
        const selected = index.querySelector<HTMLElement>('[aria-current="true"]');
        if (selected) {
            const top = selected.getBoundingClientRect().top - index.getBoundingClientRect().top;
            if (top < 0) index.scrollTop += top;
            else if (top + selected.offsetHeight > index.clientHeight) index.scrollTop += top + selected.offsetHeight - index.clientHeight;
        }
        el("#clip-none").hidden = !!visible.length || !loaded;
        el("#clip-none").textContent = search.value || topic ? "没有符合条件的摘录。" :
            removed ? "回收站是空的。" : "还没有摘录。";
        showItem(current);
        if (sync && loaded) setHash();
    }

    function resetFilters() {
        removed = false;
        search.value = topic = "";
        index.scrollTop = 0;
        expandIndex(false);
    }
    function saved(item: Excerpt) {
        version++;
        items = [item, ...items.filter(i => i.id !== item.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        selectedId = item.removed ? "" : item.id;
        resetFilters();
        if (view.hidden) location.hash = item.removed ? "#excerpts" : "#excerpt=" + item.id;
        else {
            render(true);
            el("#clip-page").scrollIntoView({ block: "start" });
        }
        changed(items);
        notice(item.removed ? "已移入摘录回收站" : "已保存到私人摘录本");
    }

    function enter(hash: string) {
        resetFilters();
        selectedId = /^#excerpt=(clip-[a-z0-9-]{1,59})$/.exec(hash)?.[1] ?? "";
        if (selectedId && items.find(i => i.id === selectedId)?.removed) removed = true;
        render();
        if (hash === "#clip" || hash.startsWith("#clip?")) {
            const params = new URLSearchParams(hash.slice(6));
            history.replaceState(null, "", "#excerpts");
            const url = sourceURL(params.get("url") ?? "")?.href;
            const text = params.get("text") ?? "";
            const title = (params.get("title") ?? "").slice(0, clipLimits.title);
            editor.open(undefined, { text, url, title });
        }
    }

    async function load() {
        const fetchId = ++version;
        const data = await request<Excerpt[]>(undefined, "excerpts");
        if (fetchId !== version) return;
        items = data;
        if (!loaded && selectedId && items.find(i => i.id === selectedId)?.removed) removed = true;
        loaded = true;
        changed(items);
        render();
    }

    async function copy() {
        if (!active) return;
        const selected = selectedText()?.text;
        try {
            await navigator.clipboard.writeText(citation(active, selected || active.quote));
            tools.hidden = true;
            notice(selected ? "已复制选段和出处" : "已复制原文和出处");
        } catch { message(err, "浏览器未允许复制，请选中文字后按 Ctrl + C。"); }
    }
    el("#clip-copy-part").onclick = el("#clip-copy").onclick = copy;
    el("#clip-copy").onmousedown = event => event.preventDefault();
    el("#clip-edit").onclick = () => { if (active) editor.open(active); };
    el("#clip-note-action").onclick = () => { if (active) editor.open(active, {}, true); };
    el("#clip-restore").onclick = async () => {
        if (!active?.removed) return;
        const button = el<HTMLButtonElement>("#clip-restore");
        button.disabled = true;
        try { saved(await saveClip("restore", active)); }
        catch (error) { message(err, error); }
        finally { button.disabled = false; }
    };
    for (const id of ["#clip-create", "#clip-first", "#paste-hint"]) el(id).onclick = () => editor.open();
    search.oninput = () => { index.scrollTop = 0; render(true); };
    trash.onclick = () => {
        const open = !removed;
        resetFilters();
        removed = open;
        expandIndex(true);
        render(true);
    };

    function available() {
        return !document.querySelector("dialog[open]") && !editorDialog.open;
    }
    document.addEventListener("paste", event => {
        if (event.defaultPrevented || !available() || !event.clipboardData
            || (event.target as Element)?.closest("input, textarea, [contenteditable]")) return;
        const files = Array.from(event.clipboardData.files);
        const text = event.clipboardData.getData("text/plain");
        if (!files.length && !text.trim()) return;
        event.preventDefault();
        editor.open(undefined, { text, files });
    });
    view.ondragover = event => { if (available()) event.preventDefault(); };
    view.ondrop = event => {
        if (!available() || !event.dataTransfer) return;
        event.preventDefault();
        const text = event.dataTransfer.getData("text/plain") || event.dataTransfer.getData("text/uri-list");
        const files = Array.from(event.dataTransfer.files);
        if (text.trim() || files.length) editor.open(undefined, { text, files });
    };
    return { load, enter, render };
}
