import { elapsed, fullDate, nextOccurrence, distance, occursOn, todayInChina, type Day, type RecordItem } from "./calendar";
import { editRequest, el, imageURL, message } from "./ui";
import type { Gallery } from "./excerpt";
import { setPhoto } from "./media";

function reference(label: string, url?: string) {
    if (!url || !/^https?:\/\//i.test(url)) return document.createTextNode(label);
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    link.textContent = label + " ↗";
    return link;
}

export function setupReader(actions: {
    locate: (item: RecordItem, date?: Day) => void;
    edit: (item: RecordItem) => void;
    restored: (item: RecordItem) => void;
}) {
    const dialog = el<HTMLDialogElement>("#detail");
    const viewer = el<HTMLDialogElement>("#viewer");
    const picture = el<HTMLImageElement>("#picture");
    const original = el<HTMLImageElement>("#viewer-image");
    const download = el<HTMLAnchorElement>("#download");
    const error = el("#detail-error");
    const restore = el<HTMLButtonElement>("#restore");
    let record: RecordItem;
    let gallery: Gallery;
    let occurrence: Day | undefined;
    let page = 0;

    function zoom(active: boolean) {
        viewer.classList.toggle("enlarged", active);
        el("#zoom span").textContent = active ? "适应窗口" : "放大";
        el(".viewer-canvas").scrollTo(0, 0);
    }
    function turn(delta: number) {
        const size = gallery.images.length;
        if (!size) return;
        page = (page + size + delta) % size;
        const file = gallery.images[page];
        const info = gallery.credits?.[file];
        const note = gallery.imageNotes?.[file];
        el(".image-credit").hidden = !info && !note;
        el("#caption").textContent = info?.caption ?? "";
        el("#image-note").textContent = note ?? "";
        const credit = el("#credit");
        credit.replaceChildren();
        if (info) {
            credit.append(
                info.author + " · ", reference(info.license, info.licenseUrl), " · ",
                reference("图片来源", info.url)
            );
        }
        const label = `${page + 1} / ${size}`;
        el("#photo-index").textContent = label;
        el("#viewer-index").textContent = label;
        picture.alt = original.alt = info?.caption || note || `${gallery.title}，第 ${page + 1} 张图`;
        if (dialog.open || !viewer.open) setPhoto(picture, imageURL(file));
        if (viewer.open) {
            zoom(false);
            setPhoto(original, imageURL(file), download);
            download.download = file;
        }
    }

    el("#full-image").onclick = () => {
        viewer.showModal();
        turn(0);
    };
    viewer.onclose = () => {
        if (original.dataset.object) URL.revokeObjectURL(original.dataset.object);
        delete original.dataset.object;
        original.removeAttribute("src");
        download.removeAttribute("href");
    };
    original.onclick = el("#zoom").onclick = () => zoom(!viewer.classList.contains("enlarged"));
    document.querySelectorAll<HTMLButtonElement>("[data-slide]").forEach(button => {
        button.onclick = () => turn(Number(button.dataset.slide));
    });
    for (const modal of [dialog, viewer]) {
        modal.addEventListener("keydown", event => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                turn(event.key === "ArrowRight" ? 1 : -1);
            }
        });
    }

    el("#locate").onclick = () => {
        dialog.close();
        actions.locate(record, occurrence);
    };
    el("#edit").onclick = () => actions.edit(record);
    restore.onclick = async () => {
        restore.disabled = true;
        try {
            const item = await editRequest("restore", record);
            dialog.close();
            actions.restored(item);
        } catch (err) {
            message(error, err);
        } finally {
            restore.disabled = false;
        }
    };

    function refreshTime() {
        const today = todayInChina();
        const passed = elapsed(record, today);
        el("#elapsed").hidden = !passed;
        el("#unknown-year").hidden = !!passed;
        if (passed) {
            el("#years").textContent = String(passed.years);
            el("#total-days").textContent = passed.days.toLocaleString("zh-CN");
        }
        const next = nextOccurrence(record, today);
        const hint = occursOn(record, today) ? "今日纪念 · " : "";
        el("#next-date").textContent = `${hint}距下次纪念日（${fullDate(next)}）还有 ${distance(today, next)} 天。`;
    }

    function open(item: RecordItem, date?: Day) {
        record = item;
        gallery = item;
        occurrence = date;
        page = 0;
        el("#detail-date").textContent = fullDate(item) + (item.year ? "" : " · 年份待考");
        el("#detail-kind").textContent = item.kind;
        el("#detail-title").textContent = item.title;
        el("#detail-note").textContent = item.note;
        el("#detail-note").hidden = !item.note;
        el("#detail-source").replaceChildren(reference(item.source, item.source));
        el("#source-block").hidden = !item.source;
        el("#references").replaceChildren(...(item.references ?? []).map(({ label, url }) => reference(label, url)));
        el(".plate").hidden = !item.images.length;
        el(".picture-controls").hidden = item.images.length < 2;
        el(".viewer-pages").hidden = item.images.length < 2;
        dialog.classList.toggle("text-only", !item.images.length);
        el("#edit").hidden = el("#locate").hidden = item.removed;
        restore.hidden = !item.removed;
        message(error);
        refreshTime();
        turn(0);
        if (!dialog.open) dialog.showModal();
        dialog.scrollTop = 0;
        el(".reading").scrollTop = 0;
    }

    function openGallery(item: Gallery, index: number) {
        gallery = item;
        page = index;
        el(".viewer-pages").hidden = item.images.length < 2;
        viewer.showModal();
        turn(0);
    }

    return { open, openGallery, refresh: () => { if (dialog.open) refreshTime(); } };
}
