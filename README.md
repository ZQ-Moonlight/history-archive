# 近现代史资料库

独立的资料整理与阅读站点，收录近现代史、文革资料与电影技术史相关文档。视觉方向参考展览海报与档案阅读空间：米黄色纸面、红金主视觉、较大的宋体标题和清晰的文档目录。

## 本地查看

```bash
npm run dev
```

默认地址：

```text
http://127.0.0.1:4323/history-archive/
```

`npm run dev` 会先执行静态构建，再启动本地预览服务。需要 Astro 原生开发模式时使用：

```bash
npm install
npm run astro:dev
```

## 构建

```bash
npm run build
```

## 内容

- Markdown 文档：`src/content/documents/`
- Markdown 图片附件：与文档并列的 `*.assets/`
- PDF 原件与参考文献：`public/files/`
- 字体文件：`public/fonts/`

更细的存放规范见 [docs/CONTENT_STORAGE.md](docs/CONTENT_STORAGE.md)。

## 部署

仓库已包含 GitHub Pages workflow：`.github/workflows/deploy.yml`。推送到 `main` 后，在 GitHub 仓库 Settings -> Pages 中选择 GitHub Actions 即可。

如果仓库名不是 `history-archive`，构建时会自动使用 GitHub 仓库名作为 base path；也可以手动设置环境变量 `SITE_BASE`。
