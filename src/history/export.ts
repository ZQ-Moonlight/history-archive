import { allRecords, confirmChange, el, message, request } from "./ui";
import { ownerFetch } from "./session";
import { imageBlob, mediaPath } from "./media";
import { isoDate, todayInChina } from "./calendar";
import type { Excerpt } from "./excerpt";
import { archive } from "./zip";
import { clockForPhotos, wait } from "./transfer";

interface Writer { write(data: Blob): Promise<void>; close():Promise<void>; abort():Promise<void> }
interface FilePicker { showSaveFilePicker?(options: { suggestedName: string }): Promise<{ createWritable(): Promise<Writer> }> }
const size = (n: number) => (n / 1000000).toLocaleString("zh-CN", {maximumFractionDigits:2}) + " MB";

export function setupBackup() {
    const button = el<HTMLButtonElement>("#backup");
    const cancel = el<HTMLButtonElement>("#cancel-backup");
    const progress = el("#backup-progress");
    const usage = el("#usage");
    const cleanup = el<HTMLButtonElement>("#cleanup");
    async function refresh() {
        try {
            const { bytes, limit, writes, daily, unused, unusedCount } = await (await ownerFetch("usage")).json();
            cleanup.hidden = !unusedCount;
            cleanup.textContent = "清理未引用图片（" + unusedCount + " 张，共 " + size(unused) + "）";
            const ratio = bytes / limit;
            el<HTMLProgressElement>("#capacity").value = 100 * ratio;
            const warn = ratio >= .8 || writes >= daily * .8;
            for (const element of [el("#quota"), usage]) element.classList.toggle("warn", warn);
            el("#quota span").textContent = warn ? "空间或日额度将满" : "空间与备份";
            const remaining = Math.max(0, Math.floor((daily - writes) / 2));
            usage.textContent = "图片已用 " + size(bytes) + " / " + size(limit) + "，剩余 " + size(Math.max(0,limit-bytes)) +
                "。今日已用 " + writes + " / " + daily + " 次写入，按写入次数还可上传最多 " + remaining +
                " 张，实际取决于图片大小和账户余量。每张含缩略图计两次写入，每天北京时间 8 点重置。" +
                (warn ? " 建议先备份。到达限制后会暂停上传新图，不会自动升级。" : "");
        } catch { usage.textContent = "暂时无法查询用量。"; }
    }
    document.addEventListener("archive-updated", refresh);
    void refresh();

    cleanup.onclick = async () => {
        if (!await confirmChange("清理未引用的图片？", "只永久删除已超过 24 小时、没有任何史料或摘录引用的上传文件，每次最多清理 12 张。回收站中的配图也会保留。", "确认清理")) return;
        cleanup.disabled = true;
        try {
            const result = await (await ownerFetch("cleanup", JSON.stringify({confirm:"unused-24h"}))).json();
            message(progress, "已清理 " + result.count + " 张未引用的图片，释放 " + size(result.reclaimed) + "。");
        } catch (err) { message(progress, err); }
        finally { cleanup.disabled = false; await refresh(); }
    };

    button.onclick = async () => {
        button.disabled = true;
        const controller = new AbortController();
        const signal = controller.signal;
        cancel.onclick = () => {
            cancel.disabled = true;
            message(progress, "正在取消备份…");
            controller.abort();
        };
        let writer: Writer | undefined;
        try {
            const name = "history-private-" + isoDate(todayInChina()) + ".zip";
            const picker = window as FilePicker;
            if (picker.showSaveFilePicker) {
                writer = await (await picker.showSaveFilePicker({ suggestedName: name })).createWritable();
            }
            const chunks: Blob[] = [];
            const zip = archive(async chunk => { if (writer) await writer.write(chunk); else chunks.push(chunk); });
            button.hidden = true;
            cancel.hidden = cancel.disabled = false;
            message(progress, "正在准备备份，请保留本页…");
            const [records, clips] = await Promise.all([allRecords(), request<Excerpt[]>(undefined, "excerpts")]);
            const photos = new Set<string>();
            for (const [folder, items] of [["records", records], ["excerpts", clips]] as const) {
                for (const item of items) {
                    signal.throwIfAborted();
                    await zip.add(folder + "/" + item.id + ".json", new Blob([JSON.stringify(item, null, 2) + "\n"]));
                    item.images.forEach(file => photos.add(file));
                }
            }
            let index = 0;
            const pace = clockForPhotos();
            for (const file of photos) {
                signal.throwIfAborted();
                const label = "备份图片 " + (++index) + " / " + photos.size;
                message(progress, label + "，请保留本页…");
                const path = mediaPath(file);
                if (path.startsWith("private:")) {
                    const ms = pace();
                    if (ms) await wait(ms, signal);
                }
                const bytes = await imageBlob(path, {
                    signal,
                    onRetry: seconds => message(progress, label + "，暂未读到图片，" + seconds + " 秒后重试…"),
                });
                signal.throwIfAborted();
                await zip.add("images/" + file, bytes);
            }
            signal.throwIfAborted();
            cancel.disabled = true;
            await zip.finish();
            if (writer) await writer.close();
            else {
                const url = URL.createObjectURL(new Blob(chunks, {type: "application/zip"}));
                const link = document.createElement("a");
                link.href = url; link.download = name; link.click();
                setTimeout(() => URL.revokeObjectURL(url), 90000);
            }
            message(progress, "已打包 " + records.length + " 条史料、" + clips.length + " 则摘录和 " + photos.size + " 张图片。请核对下载文件。");
        } catch (err) {
            await writer?.abort().catch(() => {});
            message(progress, signal.aborted || (err as Error).name === "AbortError" ? "已取消备份。" : "备份未完成。" + (err as Error).message);
        } finally {
            cancel.hidden = true;
            cancel.onclick = null;
            button.hidden = button.disabled = false;
        }
    };
}
