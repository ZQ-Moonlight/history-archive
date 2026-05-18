import { readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { withBase } from "./paths";

export interface PdfLibraryItem {
  title: string;
  href: string;
  fileNo: string;
  group: string;
  sizeLabel: string;
  path: string;
  updatedLabel: string;
}

const filesRoot = path.join(process.cwd(), "public", "files");

const toPosix = (value: string) => value.split(path.sep).join("/");

const encodeHref = (relativePath: string) =>
  withBase(`/files/${relativePath.split("/").map(encodeURIComponent).join("/")}`);

const titleFromPath = (relativePath: string) => {
  const parsed = path.posix.parse(relativePath);
  return parsed.name.replace(/[-_]+/g, " ").trim();
};

const groupFromPath = (relativePath: string) => {
  const dir = path.posix.dirname(relativePath);
  if (dir === ".") return "未分类文献";
  return dir.split("/").join(" / ");
};

const formatBytes = (bytes: number) => {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const formatDate = (date: Date) =>
  new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const walk = async (dir: string): Promise<string[]> => {
  if (!existsSync(dir)) return [];

  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries
      .filter((entry) => !entry.name.startsWith("."))
      .map(async (entry) => {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(fullPath);
        return [fullPath];
      })
  );

  return files.flat();
};

export const getPdfLibrary = async (): Promise<PdfLibraryItem[]> => {
  const files = await walk(filesRoot);
  const pdfs = files
    .map((file) => toPosix(path.relative(filesRoot, file)))
    .filter((file) => file.toLowerCase().endsWith(".pdf"))
    .sort((a, b) => a.localeCompare(b, "zh-CN"));

  return Promise.all(
    pdfs.map(async (relativePath, index) => {
      const fullPath = path.join(filesRoot, ...relativePath.split("/"));
      const fileStat = await stat(fullPath);

      return {
        title: titleFromPath(relativePath),
        href: encodeHref(relativePath),
        fileNo: `PDF-${String(index + 1).padStart(3, "0")}`,
        group: groupFromPath(relativePath),
        sizeLabel: formatBytes(fileStat.size),
        path: relativePath,
        updatedLabel: formatDate(fileStat.mtime),
      };
    })
  );
};
