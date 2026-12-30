import { distance, isValidDate, limits, todayInChina, type Day, type RecordItem } from "./calendar";
import { cardURL, confirmChange, editRequest, el, message } from "./ui";
import { setPhoto } from "./media";

export function setupEditor(onSaved: (record: RecordItem) => void) {
    const dialog = el<HTMLDialogElement>("#editor");
    const form = el<HTMLFormElement>("#record-form");
    const files = el<HTMLInputElement>("#files");
    const drop = el("#drop-zone");
    const error = el("#edit-error");
    const imageNotes = el<HTMLDetailsElement>("#image-notes");
    const noteFields = el("#note-fields");
    const position = el<HTMLSelectElement>("#position");
    const field = (name: "title" | "year" | "month" | "day" | "kind" | "note" | "source") =>
        el<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${name}"]`, form);
    let target: RecordItem | undefined;
    let kept: string[] = [];
    let additions: File[] = [];
    let notes: string[] = [];
    let urls: string[] = [];
    let cover = 0;
    let changed = false;
    let busy = false;

    function releasePreviews() {
        urls.forEach(url => URL.revokeObjectURL(url));
        urls = [];
    }

    function showCover() {
        const preview = el<HTMLImageElement>(".cover-sample img");
        const options = form.querySelectorAll<HTMLButtonElement>(".choose-cover");
        el(".cover-field").hidden = !options.length;
        if (options.length) setPhoto(preview, [...kept.map(cardURL), ...urls][cover]);
        else preview.removeAttribute("src");
        preview.style.objectPosition = `50% ${position.value}%`;
        options.forEach((button, i) => button.setAttribute("aria-pressed", String(i === cover)));
    }

    function renderPictures() {
        releasePreviews();
        urls = additions.map(file => URL.createObjectURL(file));
        const sources = [...kept.map(cardURL), ...urls];
        const list = el("#previews");
        list.replaceChildren();
        noteFields.replaceChildren();
        imageNotes.hidden = !sources.length;
        sources.forEach((url, index) => {
            const item = document.createElement("li");
            const img = document.createElement("img");
            setPhoto(img, url);
            img.alt = "";
            const choose = document.createElement("button");
            choose.type = "button";
            choose.className = "choose-cover";
            choose.title = "设为封面";
            choose.setAttribute("aria-label", `将第 ${index + 1} 张设为封面`);
            choose.onclick = () => {
                if (cover === index) return;
                cover = index;
                changed = true;
                showCover();
            };
            choose.append(img);
            const button = document.createElement("button");
            button.className = "remove-picture";
            button.type = "button";
            button.textContent = "×";
            button.setAttribute("aria-label", `移除第 ${index + 1} 张图片`);
            button.onclick = () => {
                if (index < kept.length) kept.splice(index, 1);
                else additions.splice(index - kept.length, 1);
                notes.splice(index, 1);
                if (index === cover) cover = 0;
                else if (index < cover) cover--;
                changed = true;
                message(error);
                renderPictures();
            };
            item.append(choose, button);
            list.append(item);

            const label = document.createElement("label");
            const caption = document.createElement("textarea");
            caption.rows = 2;
            caption.maxLength = limits.imageNote;
            caption.name = "imageNote";
            caption.setAttribute("aria-label", `第 ${index + 1} 张图注`);
            caption.placeholder = target?.credits?.[kept[index]] ? "补充说明，保留原图注和署名" : "拍摄时间、地点、人物或出处";
            caption.value = notes[index] ?? "";
            caption.oninput = () => { notes[index] = caption.value; };
            const copy = new Image();
            copy.alt = "";
            copy.loading = "lazy";
            setPhoto(copy, url);
            label.append(copy, caption);
            noteFields.append(label);
        });
        showCover();
    }

    function addPictures(incoming: FileList | null) {
        if (!incoming?.length || busy) return;
        const next = [...additions, ...Array.from(incoming)];
        if (next.length + kept.length > limits.images) return message(error, `每条史料最多保存 ${limits.images} 张图片。`);
        if (next.some(file => !/^image\/(jpeg|webp|png|gif)$/.test(file.type))) {
            return message(error, "请选择 JPG、PNG、WebP 或 GIF 图片。");
        }
        const MB = 1024 * 1024;
        if (next.some(file => !file.size || file.size > limits.fileMB * MB)
            || next.reduce((size, file) => size + file.size, 0) > limits.batchMB * MB) {
            return message(error, `单张图片需小于 ${limits.fileMB} MB，每次合计不超过 ${limits.batchMB} MB。`);
        }
        message(error);
        additions = next;
        notes.push(...Array<string>(incoming.length).fill(""));
        changed = true;
        renderPictures();
    }

    el("#browse").onclick = () => files.click();
    files.onchange = () => {
        addPictures(files.files);
        files.value = "";
    };
    drop.ondragover = event => {
        event.preventDefault();
        drop.classList.add("dragging");
    };
    drop.ondragleave = () => drop.classList.remove("dragging");
    drop.ondrop = event => {
        event.preventDefault();
        drop.classList.remove("dragging");
        addPictures(event.dataTransfer?.files ?? null);
    };
    document.addEventListener("paste", event => {
        if (!dialog.open || el<HTMLDialogElement>("#confirm").open || !event.clipboardData?.files.length) return;
        event.preventDefault();
        addPictures(event.clipboardData.files);
    });
    position.onchange = () => {
        el<HTMLImageElement>(".cover-sample img").style.objectPosition = `50% ${position.value}%`;
    };
    form.oninput = () => { changed = true; };
    dialog.addEventListener("cancel", async event => {
        if (!changed && !busy) return;
        event.preventDefault();
        if (!busy && await confirmChange("放弃本次修改？", "尚未保存的文字和图片将会丢失。", "放弃修改")) dialog.close();
    });
    dialog.onclose = releasePreviews;
    window.addEventListener("beforeunload", event => {
        if (changed && dialog.open) event.preventDefault();
    });

    async function commit(action: "save" | "remove") {
        if (busy) return;
        const body = new FormData(form);
        body.set("coverIndex", String(cover));
        kept.forEach(name => body.append("keep", name));
        additions.forEach(file => body.append("image", file));
        busy = true;
        message(error);
        form.inert = true;
        el("#submit span").textContent = "正在保存…";
        try {
            const item = await editRequest(action, target, action === "save" ? body : undefined);
            changed = false;
            dialog.close();
            onSaved(item);
        } catch (err) {
            message(error, err);
        } finally {
            form.inert = false;
            busy = false;
            el("#submit span").textContent = "公开保存";
        }
    }

    form.onsubmit = event => {
        event.preventDefault();
        const date = {
            year: Number(field("year").value) || null,
            month: Number(field("month").value),
            day: Number(field("day").value),
        };
        if (!field("title").value.trim()) return message(error, "请填写标题。");
        if (!isValidDate(date)) return message(error, "这一天不存在，请检查年月日。");
        if (!kept.length && !additions.length) {
            message(error, "请为这条史料至少添加一张图片。");
            el("#browse").focus();
            return;
        }
        if (date.year && distance({ ...date, year: date.year }, todayInChina()) < 0) {
            return message(error, "请填写史料发生的日期，最晚为今天。");
        }
        void commit("save");
    };
    form.onkeydown = event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
            event.preventDefault();
            if (!busy) form.requestSubmit();
        }
    };
    el("#remove").onclick = async () => {
        if (target && await confirmChange("移入回收站？", `「${target.title}」可以从全部史料的回收站恢复。`, "移入回收站")) {
            await commit("remove");
        }
    };

    return function openEditor(date: Day, record?: RecordItem) {
        form.reset();
        target = record;
        kept = record?.images.slice() ?? [];
        notes = kept.map(name => record?.imageNotes?.[name] ?? "");
        imageNotes.open = notes.some(Boolean);
        additions = [];
        cover = 0;
        field("title").value = record?.title ?? "";
        field("year").value = record?.year?.toString() ?? "";
        field("month").value = String(record?.month ?? date.month);
        field("day").value = String(record?.day ?? date.day);
        field("kind").value = record?.kind ?? "事件";
        field("note").value = record?.note ?? "";
        field("source").value = record?.source ?? "";
        el<HTMLInputElement>('[name="remind"]', form).checked = record?.remind ?? true;
        position.value = String(record?.coverPosition ?? 50);
        changed = false;
        el("#editor-title").textContent = record ? "编辑史料" : "添加史料";
        el("#remove").hidden = !record;
        message(error);
        renderPictures();
        dialog.showModal();
        dialog.scrollTop = 0;
    };
}
