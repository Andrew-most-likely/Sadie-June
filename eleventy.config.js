import fs from "node:fs";
import markdownIt from "markdown-it";
import path from "node:path";
import Image from "@11ty/eleventy-img";
import { minify } from "html-minifier-terser";
import { transform } from "lightningcss";

export default function (eleventyConfig) {

  eleventyConfig.addTemplateFormats("css");
  eleventyConfig.addExtension("css", {
    outputFileExtension: "css",
    compile: async (content) => async () =>
      transform({ filename: "style.css", code: Buffer.from(content), minify: true }).code.toString(),
  });

  eleventyConfig.addTransform("html-min", async function (content) {
    if (!(this.page.outputPath || "").endsWith(".html")) return content;
    return minify(content, {
      collapseWhitespace: true,
      conservativeCollapse: true,
      removeComments: true,
      removeRedundantAttributes: true,
      removeScriptTypeAttributes: true,
    });
  });
  eleventyConfig.addPassthroughCopy("src/robots.txt");
  eleventyConfig.addPassthroughCopy("src/466718fb397a9d5ebb6e4d4a473d768b.txt");
  eleventyConfig.addPassthroughCopy({ "src/assets/icons/favicon.ico": "favicon.ico" });
  eleventyConfig.addPassthroughCopy({ "src/.well-known": ".well-known" });
  eleventyConfig.addPassthroughCopy("src/js");
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy("src/media");
  eleventyConfig.addPassthroughCopy({
    "node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2": "fonts/mono.woff2",
    "node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2": "fonts/inter-tight.woff2",
  });

  const imgOpts = {

    widths: [480, 900, 1440],
    formats: ["avif", "webp", "jpeg"],
    sharpAvifOptions: { effort: 2 },
    outputDir: "_site/img/",
    urlPath: (process.env.PATH_PREFIX || "/") + "img/",
  };
  const imgMeta = new Map();
  eleventyConfig.on("eleventy.before", async () => {
    const works = JSON.parse(fs.readFileSync("src/_data/works.json", "utf8"));
    const site = JSON.parse(fs.readFileSync("src/_data/site.json", "utf8"));
    const files = [site.headshot, ...works.map((w) => w.image)];
    for (const file of files) {
      const src = path.join("src/images", file || "");
      if (file && fs.existsSync(src) && !imgMeta.has(file)) {
        imgMeta.set(file, await Image(src, imgOpts));
      }
    }
  });

  eleventyConfig.addFilter("artUrl", (file) => {
    const meta = imgMeta.get(file);
    if (!meta) return "/assets/share.jpg";
    const jpegs = meta.jpeg.slice().sort((a, b) => a.width - b.width);
    return (jpegs.filter((j) => j.width <= 1200).pop() || jpegs[jpegs.length - 1]).url;
  });
  eleventyConfig.addFilter("box", (file, ratio) => {
    const meta = imgMeta.get(file);
    const best = meta && meta.jpeg && meta.jpeg[meta.jpeg.length - 1];
    if (best) return `--w:${best.width};--h:${best.height}`;
    const [w, h] = String(ratio || "4/5").split("/").map(Number);
    return `--w:${w || 4};--h:${h || 5}`;
  });
  eleventyConfig.addShortcode("artimg", function (file, alt, ratio, sizes, eager) {
    const meta = imgMeta.get(file);
    if (!meta) {
      return `<div class="ph" style="aspect-ratio:${ratio || "4/5"}" role="img" aria-label="${alt}"><span>Image coming</span></div>`;
    }
    return Image.generateHTML(meta, {
      alt,
      sizes: sizes || "(min-width: 60em) 33vw, 100vw",
      loading: eager ? "eager" : "lazy",
      decoding: "async",
      ...(eager ? { fetchpriority: "high" } : {}),
    });
  });

  const newest = (works) => [...works].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  eleventyConfig.addFilter("newest", newest);
  eleventyConfig.addFilter("bySeries", (works, slug) => newest(works.filter((w) => w.series === slug)));

  eleventyConfig.addFilter("neighbors", (all, work) => {
    const list = newest(all.filter((x) => x.series === work.series));
    const i = list.findIndex((x) => x.slug === work.slug);
    return { prev: list[i - 1] || null, next: list[i + 1] || null, index: i + 1, total: list.length };
  });

  eleventyConfig.addFilter("neighborsAll", (all, work) => {
    const list = newest(all);
    const i = list.findIndex((x) => x.slug === work.slug);
    return { prev: list[i - 1] || null, next: list[i + 1] || null, index: i + 1, total: list.length };
  });
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const hexOf = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const luminance = ([r, g, b]) => {
    const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  eleventyConfig.addFilter("themeVars", (color) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(color || ""))) return "";
    const paper = rgbOf(color);
    const light = [244, 240, 232], dark = [29, 29, 31];
    const useLight = contrast(paper, light) >= contrast(paper, dark);
    const ink = useLight ? light : dark;
    const vars = {
      paper,
      ink,
      text: mixRgb(ink, paper, 0.08),
      muted: mixRgb(ink, paper, 0.35),
      rule: mixRgb(paper, ink, 0.18),
      btnBg: ink,
      btnFg: useLight ? mixRgb(paper, [0, 0, 0], 0.6) : mixRgb(paper, [255, 255, 255], 0.85),
    };
    return Object.entries(vars).map(([k, v]) => "--" + k + ":" + hexOf(v)).join(";");
  });
  eleventyConfig.addFilter("featured", (works) => newest(works.filter((w) => w.featured)));

  const split = (s) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  eleventyConfig.addFilter("clock", (s) => { const [h, m, sec] = split(Math.round(s)); const p = (n) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`; });
  eleventyConfig.addFilter("isoDuration", (s) => { const [h, m, sec] = split(Math.round(s)); return `PT${h ? h + "H" : ""}${m ? m + "M" : ""}${sec ? sec + "S" : ""}`; });
  eleventyConfig.addFilter("year", (d) => String(d).slice(0, 4));
  const markdown = markdownIt({ html: false, linkify: true, typographer: true });
  eleventyConfig.addFilter("md", (text) =>
    markdown.render(String(text || "")).replace(/<img ([^>]*?) title="w(\d{2,3})(?: (left|right))?"([^>]*)>/g, (m, a, w, side, b) => `<img ${a}${side ? ` class="al-${side}"` : ""} style="width:${Math.min(100, Number(w))}%"${b}>`));
  eleventyConfig.addFilter("postsNewest", (list) => [...(list || [])].sort((a, b) => String(b.date).localeCompare(String(a.date))));
  eleventyConfig.addFilter("postNeighbors", (list, post) => {
    const i = list.findIndex((x) => x.slug === post.slug);
    return { newer: list[i - 1] || null, older: list[i + 1] || null };
  });
  eleventyConfig.addFilter("excerpt", (post) => {
    if (post.summary) return post.summary;
    const plain = String(post.body || "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[#>*_`~-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return plain.length > 170 ? plain.slice(0, 167).trimEnd() + "..." : plain;
  });
  eleventyConfig.addFilter("niceDate", (d) =>
    new Date(d).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }));

  eleventyConfig.addFilter("byYear", (works) => {
    const groups = [];
    for (const w of newest(works)) {
      const y = String(w.date).slice(0, 4);
      let g = groups[groups.length - 1];
      if (!g || g.year !== y) groups.push((g = { year: y, items: [] }));
      g.items.push(w);
    }
    return groups;
  });

  return {
    dir: { input: "src", output: "_site", includes: "_includes", data: "_data" },
    pathPrefix: process.env.PATH_PREFIX || "/",
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
}
