import { api, ownerFetch, signedIn } from "./session";
import { readPhoto, type ReadOptions } from "./transfer";
export const base = document.body.dataset.seed!;
const onlineFile = /^(a|p)-[a-f0-9-]{36}\.(webp|jpg)$/;
const allowedFile = /^[a-z0-9-]{1,64}\.(webp|jpg)$/;

export function mediaPath(file: string, small = false) {
    if (!allowedFile.test(file)) throw new Error("图片名称不正确。");
    const variant = small ? "cards/" : "images/";
    if (!onlineFile.test(file)) return base + (small ? "cards/" : "") + file;
    if (signedIn() || file.startsWith("p-")) return "private:" + variant + file;
    return api + "public/" + variant + file;
}

export async function imageBlob(source: string, options: ReadOptions = {}) {
    return readPhoto(async () => {
        const timeout = AbortSignal.timeout(30000);
        const signal = options.signal && AbortSignal.any ? AbortSignal.any([options.signal, timeout]) : timeout;
        const res = source.startsWith("private:") ? await ownerFetch(source.slice(8), undefined, signal) :
            await fetch(source, {credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal});
        if (!res.ok || !res.headers.get("Content-Type")?.startsWith("image/")) {
            throw new Error("图片还未同步，请稍后重试。", {cause:res.status});
        }
        const bytes = await res.blob();
        if (!bytes.size) throw new Error("图片内容为空。", {cause:503});
        return bytes;
    }, options);
}

// A private file is always requested with the in-memory credential. No URLs
// carrying tokens are placed in the page, link history, or server logs.
const pending = new WeakMap<HTMLImageElement, () => void>();
const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
        const image = entry.target as HTMLImageElement;
        observer.unobserve(image);
        pending.get(image)?.();
    }
}, {rootMargin:"200px"});

const tasks = new WeakMap<HTMLImageElement, string>();
export function setPhoto(image: HTMLImageElement, source: string, download?: HTMLAnchorElement) {
    observer.unobserve(image);
    if (image.dataset.object) URL.revokeObjectURL(image.dataset.object);
    delete image.dataset.object;
    tasks.set(image, source);
    if (download) download.removeAttribute("href");
    const protectedImage = source.startsWith("private:");
    if (!protectedImage && !(api && source.startsWith(api))) {
        image.src = source;
        if (download) download.href = source;
        return;
    }
    image.removeAttribute("src");
    async function load() {
        pending.delete(image);
        try {
            const blob = await imageBlob(source, {current: () => tasks.get(image) === source && (!protectedImage || signedIn())});
            if ((protectedImage && !signedIn()) || tasks.get(image) !== source || !image.isConnected) return;
            const url = URL.createObjectURL(blob);
            image.src = url;
            if (download) {
                image.dataset.object = url;
                download.href = url;
            } else {
                const release = () => URL.revokeObjectURL(url);
                image.addEventListener("load", release, { once: true });
                image.addEventListener("error", release, { once: true });
            }
        } catch {
            if (tasks.get(image) === source) {
                image.alt = "图片暂未同步，请稍后重试";
                image.dispatchEvent(new Event("error"));
            }
        }
    }
    if (image.loading === "lazy") { pending.set(image, load); observer.observe(image); }
    else void load();
}

const staged = new WeakMap<File, { kind: string; name: string; at: number }>();
async function compress(image: HTMLImageElement, size: number, maxBytes: number, quality: number) {
    const canvas = document.createElement("canvas");
    for (let attempt = 0; attempt < 6; attempt++) {
        const ratio = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
        const target = canvas.getContext("2d", { alpha:false })!;
        target.fillStyle = "#fff"; target.fillRect(0,0,canvas.width,canvas.height);
        target.imageSmoothingQuality = "high";
        target.drawImage(image, 0, 0, canvas.width, canvas.height);
        const encode = (format: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, format, quality));
        let data = await encode("image/webp");
        if (data?.type !== "image/webp") data = await encode("image/jpeg");
        if (data && data.size && data.size <= maxBytes) {
            canvas.width = canvas.height = 1;
            return data;
        }
        size = Math.round(size * 0.83);
        quality = Math.max(.7, quality - .04);
    }
    throw new Error("图片压缩后仍太大，请裁切后再试。");
}
async function upload(file: File, kind: string) {
    const existing = staged.get(file);
    if (existing?.kind === kind && Date.now() - existing.at < 3600000) return existing.name;
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
        image.src = url;
        await image.decode().catch(() => { throw new Error("无法读取图片，请检查格式及文件是否完整。"); });
        if (!image.naturalWidth || !image.naturalHeight) throw new Error("无法读取图片尺寸。");
        const full = await compress(image, 2560, 1600000, .92);
        const thumb = await compress(image, 480, 128000, .82);
        const body = new FormData();
        body.set("full", full, "full");
        body.set("card", thumb, "card");
        const res = await ownerFetch("upload/" + kind, body);
        const { name } = await res.json();
        if (!onlineFile.test(name)) throw new Error("没有收到图片的保存凭据，请重试。");
        staged.set(file, { name, kind, at: Date.now() });
        return name;
    } finally { URL.revokeObjectURL(url); }
}

export async function prepareUpload(body: FormData, kind: string) {
    const files = body.getAll("image");
    const status = document.querySelector(kind === "excerpts" ? "#clip-submit span" : "#submit span")!;
    for (const [index, file] of files.entries()) {
        if (!(file instanceof File)) throw new Error("请重新选择图片。");
        status.textContent = "上传 " + (index + 1) + "/" + files.length;
        body.append("addition", await upload(file, kind));
    }
    body.delete("image");
    status.textContent = "保存中…";
}
