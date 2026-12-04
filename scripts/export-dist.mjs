import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();
const outputPublicDir = path.join(rootDir, ".output", "public");
const outputServerEntry = path.join(rootDir, ".output", "server", "index.mjs");
const distDir = path.join(rootDir, "dist");

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

async function main() {
  if (!fs.existsSync(outputPublicDir)) {
    throw new Error(".output/public not found — run `vite build` first.");
  }

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });
  copyRecursive(outputPublicDir, distDir);

  if (fs.existsSync(outputServerEntry)) {
    const serverMod = await import(pathToFileURL(outputServerEntry).href);
    const handler = serverMod.default ?? serverMod;
    if (handler && typeof handler.fetch === "function") {
      const res = await handler.fetch(
        new Request("http://127.0.0.1/"),
        {},
        { waitUntil() {} },
      );
      const html = await res.text();
      fs.writeFileSync(path.join(distDir, "index.html"), html, "utf-8");
      console.log(`Exported pre-rendered dist/index.html (${html.length} bytes)`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
