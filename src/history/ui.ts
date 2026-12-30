import type { RecordItem } from "./calendar";
import { api, ownerFetch, signedIn } from "./session";
import { base, mediaPath, prepareUpload } from "./media";

export function el<T extends HTMLElement = HTMLElement>(selector: string, parent: ParentNode = document): T {
    const result = parent.querySelector<T>(selector);
    if (!result) throw new Error("未找到页面元素 " + selector);
    return result;
}

export const imageURL = (name: string) => mediaPath(name);
export const cardURL = (name: string) => mediaPath(name, true);

let seed: RecordItem[] | undefined;
export async function seedRecords() {
    if (!seed) {
        const res = await fetch(base + "records.json", {credentials: "omit"});
        if (!res.ok) throw new Error("暂时无法读取公开史料。");
        seed = await res.json() as RecordItem[];
    }
    return seed;
}
export async function allRecords() {
    const originals = await seedRecords();
    if (!api) return originals;
    const res = signedIn() ? await ownerFetch("records") :
        await fetch(api + "feed", { credentials:"omit", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(9000) })
            .catch(() => null);
    if (!res?.ok) throw new Error("暂时无法同步，当前显示已收录的公开史料。");
    const delta: RecordItem[] = await res.json();
    const merged = new Map(originals.map(record => [record.id, record]));
    for (const record of delta) {
        if (record.removed && !signedIn()) merged.delete(record.id);
        else merged.set(record.id, record);
    }
    return [...merged.values()];
}

export async function request<T>(body?: FormData, path: "records" | "excerpts" | "article" = "records", signal?: AbortSignal): Promise<T> {
    if (!body && path === "records") return await allRecords() as T;
    if (body && path !== "article" && body.get("action") === "save") await prepareUpload(body, path);
    const response = await ownerFetch(path, body, signal);
    const result = await response.json().catch(() => null);
    if (!result) throw new Error("云端未确认保存结果，请先核对资料。");
    if (body && path !== "article") document.dispatchEvent(new Event("archive-updated"));
    return result;
}

export function editRequest(action: "remove" | "restore" | "save", record?: RecordItem, body = new FormData()) {
    body.set("action", action);
    body.set("id", record?.id ?? "");
    body.set("revision", String(record?.revision ?? 0));
    return request<RecordItem>(body);
}

export function message(area: HTMLElement, error?: unknown) {
    area.hidden = !error;
    area.textContent = error instanceof Error ? error.message : String(error ?? "");
}

let noticeTimer: number;
export function notice(text: string) {
    const toast = el("#notice");
    toast.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { toast.textContent = ""; }, 2800);
}

export function confirmChange(title: string, note: string, action: string) {
    const prompt = el<HTMLDialogElement>("#confirm");
    el("#confirm-title").textContent = title;
    el("#confirm-note").textContent = note;
    el("#confirm-action").textContent = action;
    prompt.returnValue = "";
    prompt.showModal();
    return new Promise<boolean>(resolve => {
        prompt.addEventListener("close", () => resolve(prompt.returnValue === "yes"), { once: true });
    });
}

export function setupDialogs() {
    document.querySelectorAll("dialog").forEach(dialog => {
        function requestClose() {
            // Respect the editor's unsaved-changes guard on older browsers too.
            if ("requestClose" in dialog && typeof dialog.requestClose === "function") dialog.requestClose();
            else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
        }
        dialog.querySelectorAll("[data-close]").forEach(button =>
            button.addEventListener("click", requestClose));
        dialog.addEventListener("click", event => {
            if (event.target !== dialog) return;
            const rect = dialog.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) requestClose();
        });
    });
    el("#local-info").onclick = el("#quota").onclick = () => {
        el<HTMLDialogElement>("#storage-info").showModal();
        if (signedIn()) document.dispatchEvent(new Event("archive-updated"));
    };
}
