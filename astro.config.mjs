import { defineConfig } from "astro/config";

const repositoryName = process.env.GITHUB_REPOSITORY?.split("/").at(-1);
const base = process.env.SITE_BASE ?? (repositoryName ? `/${repositoryName}/` : "/history-archive/");

export default defineConfig({
  site: "https://ZQ-Moonlight.github.io",
  base,
  devToolbar: {
    enabled: false,
  },
});
