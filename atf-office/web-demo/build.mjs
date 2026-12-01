// 体験版（1ファイルのHTML）を作る：node web-demo/build.mjs <出力先>
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
const here = path.dirname(new URL(import.meta.url).pathname);
const out = process.argv[2] ?? path.join(here, "dist", "index.html");
const shim = { name: "crypto-shim", setup(b) { b.onResolve({ filter: /^(node:)?crypto$/ }, () => ({ path: path.join(here, "crypto-shim.ts") })); } };
const r = await build({ entryPoints: [path.join(here, "app.ts")], bundle: true, format: "iife", minify: true, write: false, target: "es2020", platform: "browser", plugins: [shim] });
const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = fs.readFileSync(path.join(here, "template.html"), "utf8").replace("/*BUNDLE*/", () => js);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`${out} (${(html.length / 1024).toFixed(0)} KB)`);
