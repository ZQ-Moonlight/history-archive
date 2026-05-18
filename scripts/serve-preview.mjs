import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../dist/", import.meta.url)));
const base = (process.env.SITE_BASE ?? "/history-archive/").replace(/\/+$/, "");
const port = Number(process.env.PORT ?? 4323);

const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
]);

const sendText = (response, status, body) => {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  response.end(body);
};

const safeResolve = (relativePath) => {
  const target = path.resolve(root, relativePath);
  const rootPrefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (target !== root && !target.startsWith(rootPrefix)) return undefined;
  return target;
};

createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/") {
    response.writeHead(302, { location: `${base}/` });
    response.end();
    return;
  }

  if (pathname !== base && !pathname.startsWith(`${base}/`)) {
    sendText(response, 404, "Not found");
    return;
  }

  const relativePath = pathname === base || pathname === `${base}/`
    ? "index.html"
    : pathname.slice(base.length + 1);
  const target = safeResolve(relativePath);

  if (!target) {
    sendText(response, 403, "Forbidden");
    return;
  }

  const filePath = existsSync(target) && statSync(target).isDirectory()
    ? path.join(target, "index.html")
    : target;

  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    sendText(response, 404, "Not found");
    return;
  }

  response.writeHead(200, {
    "content-type": mimeTypes.get(path.extname(filePath).toLowerCase()) ?? "application/octet-stream",
  });
  createReadStream(filePath).pipe(response);
}).listen(port, "127.0.0.1", () => {
  console.log(`history archive preview: http://127.0.0.1:${port}${base}/`);
});
