import { build } from "esbuild";
import { build as viteBuild } from "vite";
import { mkdirSync, cpSync, writeFileSync, copyFileSync } from "node:fs";
import { existsSync, readFileSync } from "node:fs";
import { resolve, join, relative, basename, dirname } from "node:path";
const dir = resolve(process.argv[2] || "deliverables/order-34/app");
for (const sub of ["ui/assets", "node_modules", "models"])
  mkdirSync(join(dir, sub), { recursive: true });
await build({
  entryPoints: ["scripts/service34.cts"],
  bundle: true,
  external: ["node-llama-cpp"],
  platform: "node",
  format: "cjs",
  minify: true,
  outfile: join(dir, "server.cjs"),
});
const out = await viteBuild({
  build: {
    write: false,
    copyPublicDir: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve("apps/web/src/modules/m34/standalone.tsx"),
      output: { inlineDynamicImports: true },
    },
  },
});
const js = out.output.find((e) => e.type === "chunk" && e.isEntry).code,
  css = out.output.find(
    (e) => e.type === "asset" && e.fileName.endsWith(".css"),
  ).source;
writeFileSync(join(dir, "ui/assets/cafe34.js"), js);
writeFileSync(join(dir, "ui/assets/cafe34.css"), css);
writeFileSync(
  join(dir, "ui/index.html"),
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>同桌咖啡 · 远程上岗工作台</title><link rel="stylesheet" href="/assets/cafe34.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/assets/cafe34.js"></script></body></html>',
);
copyFileSync("apps/web/public/cafe-mic.js", join(dir, "ui/cafe-mic.js"));
