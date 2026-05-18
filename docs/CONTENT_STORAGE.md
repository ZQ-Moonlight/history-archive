# 内容与资料存放规范

## Markdown 文章

把文章放在：

```text
src/content/documents/
```

推荐结构：

```text
src/content/documents/
  cultural-revolution-notes.md
  cultural-revolution-notes.assets/
    deconstruction-timeline.jpg
```

Markdown 内的相对图片路径可以继续写成：

```md
![说明](./cultural-revolution-notes.assets/image.jpg)
```

## PDF 原件与参考文献

把 PDF 放在：

```text
public/files/
```

推荐结构：

```text
public/files/
  documents/
    cultural-revolution-notes/
      source-a.pdf
  references/
    film-technology/
      book-excerpt.pdf
```

这些 PDF 会在首页的“PDF 文献柜”里自动出现。

如果某篇 Markdown 有固定关联 PDF，可以在 frontmatter 中写：

```yaml
pdfs:
  - title: "资料原件"
    href: "/files/documents/cultural-revolution-notes/source-a.pdf"
    label: "PDF"
    description: "与本文对应的扫描件或参考文献。"
```
