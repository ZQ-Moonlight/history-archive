# 红色工业资料基地

独立的中国近现代史与文革资料分析站点。视觉方向参考“新中国设计的诞生”式展陈语言：米黄展墙、正红底板、金色立体字、卷宗目录与油印纸阅读面。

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

- Markdown 文章：`src/content/documents/`
- Markdown 图片附件：与文章并列的 `*.assets/`
- PDF 原件与参考文献：`public/files/`

更细的存放规范见 [docs/CONTENT_STORAGE.md](docs/CONTENT_STORAGE.md)。

## 部署

仓库已包含 GitHub Pages workflow：`.github/workflows/deploy.yml`。推送到 `main` 后，在 GitHub 仓库 Settings -> Pages 中选择 GitHub Actions 即可。

如果仓库名不是 `history-archive`，构建时会自动使用 GitHub 仓库名作为 base path；也可以手动设置环境变量 `SITE_BASE`。
