import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const documents = defineCollection({
  loader: glob({
    pattern: "**/*.md",
    base: "./src/content/documents",
    generateId: ({ entry }) => entry.replace(/\/index\.md$/, "").replace(/\.md$/, ""),
  }),
  schema: ({ image }) =>
    z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      pubDate: z.coerce.date().optional(),
      updatedDate: z.coerce.date().optional(),
      heroImage: z.union([image(), z.string()]).optional(),
      archiveNo: z.string().optional(),
      classification: z.string().default("内部参阅"),
      tags: z.array(z.string()).default([]),
      pdfs: z
        .array(
          z.object({
            title: z.string(),
            href: z.string(),
            label: z.string().default("PDF"),
            description: z.string().optional(),
          })
        )
        .default([]),
      draft: z.boolean().default(false),
      privateArchive: z.boolean().default(false),
    }),
});

export const collections = { documents };
