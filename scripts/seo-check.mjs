

import fs from "node:fs";
import path from "node:path";

const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (f.name !== "img" && f.name !== "fonts") walk(p); }
    else if (f.name.endsWith(".html")) files.push(p);
  }
})("_site");

const titles = {};
const problems = [];
for (const f of files) {
  const html = fs.readFileSync(f, "utf8");
  const rel = f.replaceAll("\\", "/").replace("_site", "");
  const title = (html.match(/<title>(.*?)<\/title>/) || [])[1] || "";
  (titles[title] ||= []).push(rel);
  const desc = (html.match(/<meta name="?description"? content="?([^">]*)/) || [])[1] || "";
  const bad = [];
  if (!title) bad.push("no title");
  if (desc.length < 30) bad.push(`short description (${desc.length})`);
  if (!/<link rel="?canonical"? href="?https:\/\/sadiejune\.com/.test(html)) bad.push("no canonical");
  if (!/og:image"? content="?https:\/\/sadiejune\.com\/(assets|img)\//.test(html)) bad.push("no og:image");
  if (!/twitter:card/.test(html)) bad.push("no twitter card");
  const blocks = [...html.matchAll(/<script type="?application\/ld\+json"?>(.*?)<\/script>/gs)].map((m) => m[1]);
  if (!blocks.length) bad.push("no JSON-LD");
  for (const b of blocks) { try { JSON.parse(b); } catch { bad.push("invalid JSON-LD"); } }
  const h1 = (html.match(/<h1[ >]/g) || []).length;
  if (h1 !== 1 && !rel.includes("404")) bad.push(`h1 count ${h1}`);
  if (bad.length) problems.push(`${rel}: ${bad.join(", ")}`);
}
const dup = Object.entries(titles).filter(([, p]) => p.length > 1);
console.log(`pages checked: ${files.length}`);
console.log(`pages with problems: ${problems.length}`);
problems.forEach((p) => console.log("  " + p));
console.log(`duplicate titles: ${dup.length ? dup.map(([t, p]) => `"${t}" on ${p.length} pages`).join("; ") : "none"}`);
for (const s of ["/index.html", "/about/index.html", "/series/video/index.html"]) {
  const html = fs.readFileSync("_site" + s, "utf8");
  const m = html.match(/application\/ld\+json"?>(.*?)<\/script>/s);
  console.log(`${s}\n   title: ${(html.match(/<title>(.*?)<\/title>/) || [])[1]}\n   structured data: ${JSON.parse(m[1])["@graph"].map((n) => n["@type"]).join(", ")}`);
}
