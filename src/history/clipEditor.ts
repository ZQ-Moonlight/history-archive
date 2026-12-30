import { isoDate, limits, todayInChina } from "./calendar";
import { clipLimits, libraryURL, markStart, sourceURL, splitTags, type Excerpt, type ExtractedText } from "./excerpt";
import { cardURL, confirmChange, el, message, request } from "./ui";
import { setPhoto } from "./media";

export async function saveClip(action: "save" | "remove" | "restore", item?: Excerpt, data = new FormData()) {
    data.set("action", action);
    data.set("id", item?.id ?? "");
    data.set("revision", String(item?.revision ?? 0));
    return request<Excerpt>(data, "excerpts");
}

type Mark = { text: string; start: number };
type Capture = { text?: string; title?: string; url?: string; files?: File[]; mark?: Mark };
type Photo = { name: string; note: string; upload?: File; src: string };

export function setupClipEditor(collection: () => Excerpt[], saved: (item: Excerpt) => void) {
    const dialog = el<HTMLDialogElement>("#clip-editor");
    const form = el<HTMLFormElement>("#clip-form");
    const files = el<HTMLInputElement>("#clip-files");
    const error = el("#clip-error");
    const status = el("#clip-import-status");
    const retrieve = el<HTMLButtonElement>("#clip-import");
    const submit = el<HTMLButtonElement>("#clip-submit");
    const quote = el<HTMLTextAreaElement>("#quote-text");
    const input = (key: string) => el<HTMLInputElement>('[name="' + key + '"]', form);
    const link = input("url");
    const date = input("date");
    const tags = input("tags");
    const existing = el("#clip-existing");
    let photos: Photo[] = [];
    let marks: Mark[] = [];
    let record: Excerpt | undefined;
    let changed = false;
    let saving = false;
    let reading: AbortController | undefined;
    let timer = 0;

    function showDate() {
        el(".clip-remind", form).hidden = !date.value;
        el("#clip-date-hint").textContent = date.value ? "仅在你登录后的日历中标记原文日期。" : "填原文日期后，仅在你登录后的日历中标记。日期不详可以留空。";
    }
    function showTags() {
        const selected = splitTags(tags.value);
        const recent = collection().filter(item => !item.removed).flatMap(item => item.tags);
        const options = [...new Set(["文艺批示", "电影", "曲艺", "调查研究", ...recent])].slice(0, 8);
        el("#clip-suggestions").replaceChildren(...options.map(tag => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = tag;
            const included = selected.includes(tag);
            button.setAttribute("aria-pressed", String(included));
            button.onclick = () => {
                tags.value = (included ? selected.filter(t => t !== tag) : [...selected, tag]).join("、");
                changed = true;
                showTags();
            };
            return button;
        }));
    }

    function showMarks() {
        el("#clip-marks").replaceChildren(...marks.map(({ text: mark }, index) => {
            const line = document.createElement("li");
            const text = document.createElement("span");
            text.textContent = mark;
            text.title = mark;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.setAttribute("aria-label", "取消第 " + (index + 1) + " 处画线");
            remove.textContent = "×";
            remove.onclick = () => { marks.splice(index, 1); changed = true; showMarks(); };
            line.append(text, remove);
            return line;
        }));
    }
    function addMark({ text, start }: Mark) {
        if (!text) {
            quote.focus();
            return message(error, "先在摘录原文里选中一句话，再点画线。");
        }
        if (marks.some(mark => mark.text === text && mark.start === start)) return;
        if (marks.length >= clipLimits.marks) return message(error, "一则摘录最多画线 40 处。");
        marks.push({ text, start });
        changed = true;
        message(error);
        showMarks();
    }
    el("#clip-mark").onmousedown = e => e.preventDefault();
    el("#clip-mark").onclick = () => {
        const selected = quote.value.slice(quote.selectionStart, quote.selectionEnd);
        addMark({ text: selected.trim(), start: quote.selectionStart + selected.length - selected.trimStart().length });
    };

    function showPhotos() {
        el("#clip-attachments").replaceChildren(...photos.map((photo, index) => {
            const row = document.createElement("div");
            const image = document.createElement("img");
            setPhoto(image, photo.src);
            image.alt = "摘录配图 " + (index + 1);
            const caption = document.createElement("input");
            caption.placeholder = "给这张图片写图注";
            caption.setAttribute("aria-label", "第 " + (index + 1) + " 张摘录图注");
            caption.value = photo.note;
            caption.maxLength = limits.imageNote;
            caption.oninput = () => { photo.note = caption.value; };
            const remove = document.createElement("button");
            remove.type = "button";
            remove.textContent = "×";
            remove.setAttribute("aria-label", "移除第 " + (index + 1) + " 张摘录图片");
            remove.onclick = () => {
                if (photo.upload) URL.revokeObjectURL(photo.src);
                photos.splice(index, 1);
                changed = true;
                showPhotos();
            };
            row.append(image, caption, remove);
            return row;
        }));
    }
    function addImages(incoming: File[]) {
        if (!incoming.length || saving) return;
        if (photos.length + incoming.length > limits.images) return message(error, "一则摘录最多添加 12 张图片。");
        if (incoming.some(file => !/^image\/(jpeg|png|webp|gif)$/i.test(file.type))) {
            return message(error, "请添加 JPG、PNG、WebP 或 GIF 图片。");
        }
        const total = photos.reduce((sum, p) => sum + (p.upload?.size ?? 0), 0) + incoming.reduce((sum, f) => sum + f.size, 0);
        if (total > limits.batchMB * 1048576 || incoming.some(file => !file.size || file.size > limits.fileMB * 1048576)) {
            return message(error, "单张图片最多 20 MB，每次合计最多 50 MB。");
        }
        for (const upload of incoming) photos.push({ name: upload.name, note: "", upload, src: URL.createObjectURL(upload) });
        message(error);
        changed = true;
        showPhotos();
    }
    el("#clip-browse").onclick = () => files.click();
    files.onchange = () => {
        addImages(Array.from(files.files ?? []));
        files.value = "";
    };
    dialog.ondragover = event => {
        if (event.dataTransfer?.types.includes("Files")) {
            event.preventDefault();
            dialog.classList.add("dragging");
        }
    };
    dialog.ondragleave = () => dialog.classList.remove("dragging");
    dialog.ondrop = event => {
        dialog.classList.remove("dragging");
        if (!event.dataTransfer?.files.length) return;
        event.preventDefault();
        addImages(Array.from(event.dataTransfer.files));
    };
    dialog.onpaste = event => {
        if (!event.clipboardData?.files.length || saving) return;
        event.preventDefault();
        addImages(Array.from(event.clipboardData.files));
    };

    function stopImport() {
        window.clearTimeout(timer);
        reading?.abort();
        reading = undefined;
        retrieve.textContent = "读取原文";
        submit.disabled = false;
    }
    function showDuplicate() {
        const current = link.value.trim();
        const other = current && collection().find(item => !item.removed && item.id !== record?.id
            && (item.url === current || (libraryURL(current) && libraryURL(current) === libraryURL(item.url))));
        existing.hidden = !other;
        existing.textContent = other ? "这个网址已收录，可以继续摘录其他段落。" : "";
    }
    async function readSource() {
        stopImport();
        const url = libraryURL(link.value);
        if (!url) return;
        const controller = new AbortController();
        reading = controller;
        submit.disabled = true;
        retrieve.textContent = "取消读取";
        status.textContent = "正在读取文库…";
        const data = new FormData();
        data.set("url", url);
        try {
            const article = await request<ExtractedText>(data, "article", controller.signal);
            if (controller.signal.aborted || !dialog.open || libraryURL(link.value) !== url) return;
            const keep = !!quote.value.trim();
            if (!keep) quote.value = article.quote;
            for (const key of ["title", "author", "source", "date"] as const) {
                const field = input(key);
                if (!field.value.trim()) field.value = article[key];
            }
            changed = true;
            showDate();
            status.textContent = keep ? "已保留选段，补上空缺的出处。" : "已读取，请核对原文和日期。";
        } catch (err) {
            if (!controller.signal.aborted) status.textContent = (err as Error).message;
        } finally {
            if (reading === controller) stopImport();
        }
    }
    function linkChanged(auto: boolean) {
        stopImport();
        showDuplicate();
        status.textContent = "";
        const supported = libraryURL(link.value);
        retrieve.hidden = !supported;
        if (supported && auto && !record && !quote.value.trim()) {
            submit.disabled = true;
            timer = window.setTimeout(readSource, 250);
        } else if (sourceURL(link.value) && !supported && !quote.value.trim()) {
            status.textContent = "可先存网址，或从网页复制需要的文字。";
        }
    }
    retrieve.onclick = () => {
        if (reading) {
            stopImport();
            status.textContent = "已取消读取，可先保存网址。";
        } else void readSource();
    };
    link.oninput = () => linkChanged(true);
    quote.oninput = event => {
        const value = quote.value.trim();
        const typed = event instanceof InputEvent && event.inputType === "insertText" && event.data?.length === 1;
        if (!typed && !link.value.trim() && sourceURL(value)) {
            link.value = value;
            quote.value = "";
            linkChanged(true);
        }
        if (marks.length) {
            marks = marks.map(({ text, start }) => ({ text, start: markStart(quote.value, text, start) }))
                .filter(mark => mark.start >= 0);
            showMarks();
        }
    };
    date.oninput = showDate;
    tags.oninput = showTags;
    form.oninput = () => { changed = true; message(error); };

    async function commit(action: "remove" | "save") {
        if (saving || (action === "save" && submit.disabled)) return;
        const body = new FormData(form);
        if (action === "save" && !quote.value.trim() && !link.value.trim() && !photos.length) {
            quote.focus();
            return message(error, "粘贴文字、网址，或添加一张图片，就能保存。");
        }
        for (const photo of photos) {
            if (photo.upload) body.append("image", photo.upload);
            else body.append("keep", photo.name);
            body.append("imageNote", photo.note);
        }
        const leading = quote.value.length - quote.value.trimStart().length;
        for (const mark of marks) {
            body.append("highlight", mark.text);
            body.append("highlightStart", String(mark.start - leading));
        }
        stopImport();
        saving = true;
        form.inert = true;
        el("#clip-submit span").textContent = "保存中…";
        try {
            const item = await saveClip(action, record, action === "save" ? body : undefined);
            changed = false;
            dialog.close();
            saved(item);
        } catch (err) { message(error, err); }
        finally {
            form.inert = false;
            saving = false;
            el("#clip-submit span").textContent = "保存摘录";
        }
    }
    form.onsubmit = event => { event.preventDefault(); void commit("save"); };
    form.onkeydown = event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
            event.preventDefault();
            if (!submit.disabled) form.requestSubmit();
        }
    };
    el("#clip-remove").onclick = async () => {
        if (record && await confirmChange("移入回收站？", "可从文艺摘录的回收站恢复原文、图片和笔记。", "移入回收站")) {
            await commit("remove");
        }
    };
    dialog.addEventListener("cancel", async event => {
        if (!changed && !saving) return;
        event.preventDefault();
        if (!saving && await confirmChange("放弃这次修改？", "新写的文字和图片还没有保存。", "放弃修改")) dialog.close();
    });
    window.addEventListener("beforeunload", event => { if (dialog.open && changed) event.preventDefault(); });
    dialog.onclose = () => {
        stopImport();
        for (const p of photos) if (p.upload) URL.revokeObjectURL(p.src);
        photos = [];
        form.reset();
    };

    function open(item?: Excerpt, draft: Capture = {}, focusNote = false) {
        if (dialog.open) return;
        form.reset();
        record = item;
        el("#clip-editor-title").textContent = item ? "编辑摘录" : "写摘录";
        el("#clip-remove").hidden = !item;
        const draftLink = sourceURL(draft.text?.trim() ?? "") && !draft.url ? draft.text?.trim() : "";
        quote.value = item?.quote ?? (draftLink ? "" : draft.text ?? "");
        link.value = item?.url ?? draft.url ?? draftLink ?? "";
        input("title").value = item?.title ?? draft.title ?? "";
        input("source").value = item?.source ?? "";
        input("author").value = item?.author ?? "";
        date.max = isoDate(todayInChina());
        date.value = item?.date ?? "";
        tags.value = item?.tags.join("、") ?? "";
        input("remind").checked = item?.remind ?? false;
        el<HTMLTextAreaElement>('[name="note"]', form).value = item?.note ?? "";
        photos = item?.images.map(name => ({ name, src: cardURL(name), note: item.imageNotes?.[name] ?? "" })) ?? [];
        marks = item?.highlights.map((text, i) => ({ text, start: markStart(item.quote, text, item.highlightStarts?.[i]) })) ?? [];
        changed = !!(draft.text || draft.url);
        message(error);
        showMarks(); showDate(); showTags(); showPhotos();
        linkChanged(!!draftLink);
        dialog.showModal();
        dialog.scrollTop = 0;
        quote.scrollTop = 0;
        if (draft.files?.length) addImages(draft.files);
        if (draft.mark) {
            addMark(draft.mark);
            quote.setSelectionRange(draft.mark.start, draft.mark.start + draft.mark.text.length);
        }
        if (focusNote) el('[name="note"]', form).focus();
        else quote.focus({ preventScroll: true });
    }
    return { open, showDuplicate };
}
