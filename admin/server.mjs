import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const worksFile = path.join(root, "src/_data/works.json");
const seriesFile = path.join(root, "src/_data/series.json");
const PORT = 4747;
const PHONE = process.argv.includes("--phone");
const TOKEN = crypto.randomBytes(16).toString("hex");
const FORMATS = new Set(["jpeg", "png", "webp", "avif", "tiff"]);
const MAX_BYTES = 60 * 1024 * 1024;

const KINDS = {
  watercolors: { medium: "Watercolor" },
  "album-art": { medium: "Album cover" },
};

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const nextSlug = (works, title) => {
  const taken = new Set(works.map((w) => w.slug));
  const base = slugify(title);
  if (!base || base === "untitled") {
    const top = works.reduce((m, w) => { const n = /^untitled-(\d+)$/.exec(w.slug); return n ? Math.max(m, +n[1]) : m; }, 0);
    return "untitled-" + (top + 1);
  }
  let slug = base, i = 2;
  while (taken.has(slug)) slug = base + "-" + i++;
  return slug;
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on("data", (c) => { size += c.length; if (size > MAX_BYTES) { reject(new Error("File too large (60 MB max)")); req.destroy(); } else chunks.push(c); });
  req.on("end", () => resolve(Buffer.concat(chunks)));
  req.on("error", reject);
});

const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type + "; charset=utf-8", "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const videoId = (input) => {
  const raw = String(input || "").trim();
  if (/^[\w-]{11}$/.test(raw)) return raw;
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } catch { return null; }
  const h = u.hostname.replace(/^(www|m)\./, "");
  let id = null;
  if (h === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (h === "youtube.com" || h === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else { const m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname); if (m) id = m[1]; }
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
};

const lookupVideo = async (id) => {
  const out = { id, title: "", seconds: 0, date: "", embeddable: true, found: false };
  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(15000) });
    const html = await r.text();
    const m = html.match(/var ytInitialPlayerResponse = (\{.*?\});(?:var |<\/script>)/s);
    if (m) {
      const p = JSON.parse(m[1]);
      const d = p.videoDetails || {};
      const mf = (p.microformat && p.microformat.playerMicroformatRenderer) || {};
      const status = p.playabilityStatus && p.playabilityStatus.status;
      if (d.title && status === "OK") {
        out.found = true;
        out.title = d.title;
        out.seconds = Number(d.lengthSeconds) || 0;
        out.date = String(mf.publishDate || mf.uploadDate || "").slice(0, 10);
        out.embeddable = mf.isEmbeddable !== false;
      } else if (status && status !== "OK") out.unavailable = status;
    }
  } catch {}
  if (!out.title && !out.unavailable) {
    try {
      const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id), { signal: AbortSignal.timeout(15000) });
      if (r.ok) { const j = await r.json(); out.title = String(j.title || ""); }
      else if (r.status === 401) out.embeddable = false;
      else if (r.status === 404 || r.status === 400) out.unavailable = "NOT_FOUND";
    } catch {}
  }
  return out;
};

const fetchThumb = async (id) => {
  for (const name of ["maxresdefault", "sddefault", "mqdefault"]) {
    try {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { signal: AbortSignal.timeout(15000) });
      if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); if (b.length > 2000) return b; }
    } catch {}
  }
  return null;
};

const trimBars = async (buf) => {
  const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const rowMax = (y) => { let mx = 0; for (let x = 0; x < W; x++) mx = Math.max(mx, data[y * W + x]); return mx; };
  let top = 0, bottom = 0;
  while (top < H && rowMax(top) < 24) top++;
  while (bottom < H && rowMax(H - 1 - bottom) < 24) bottom++;
  const padded = W === 640 && H === 480 && top / H > 0.08 && top / H < 0.16 && bottom / H > 0.08 && bottom / H < 0.16;
  return padded ? sharp(buf).extract({ left: 0, top, width: W, height: H - top - bottom }) : sharp(buf);
};

const addVideo = async (meta) => {
  const id = videoId(meta.id || meta.url);
  if (!id) throw new Error("That link is not supported. Use a YouTube link.");
  const works = readJson(worksFile);
  if (works.some((w) => w.youtubeId === id)) throw new Error("That video is already on the site.");

  const found = await lookupVideo(id);
  const title = String(meta.title || "").trim() || found.title;
  if (!title) throw new Error("Add a title.");
  const seconds = found.seconds || Math.max(0, Math.round(Number(meta.seconds) || 0));
  if (!seconds) throw new Error("Add the video length.");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(meta.date) ? meta.date : (found.date || new Date().toISOString().slice(0, 10));
  const medium = String(meta.medium || "").trim().slice(0, 80) || "Video";

  const thumb = await fetchThumb(id);
  if (!thumb) throw new Error("Could not get the video thumbnail. Check that the video is public or unlisted.");
  const rel = `video/${id}.jpg`;
  const out = path.join(root, "src/images", rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const info = await (await trimBars(thumb)).jpeg({ quality: 92, mozjpeg: true }).toFile(out);

  const slug = nextSlug(works, title);
  const tags = ["video"];
  if (medium.toLowerCase() !== "video") tags.push(medium.toLowerCase());
  works.push({
    slug, title, series: "video", date, medium, size: "", image: rel, ratio: `${info.width}/${info.height}`,
    alt: `Still from the video “${title}”`, note: String(meta.note || "").trim(), tags, status: "", buyUrl: "", youtubeId: id, duration: seconds,
  });
  fs.writeFileSync(worksFile, JSON.stringify(works, null, 2) + "\n");
  return { slug, id };
};

const git = (args) => new Promise((resolve) => {
  execFile("git", args, { cwd: root, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: (stdout + stderr).trim() }));
});

const addWork = async (buf, meta) => {
  const kind = KINDS[meta.series];
  if (!kind) throw new Error("Choose a category.");
  const medium = String(meta.medium || "").trim().slice(0, 80) || kind.medium;
  const alt = String(meta.alt || "").trim();
  if (alt.length < 8) throw new Error("Add a description.");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(meta.date) ? meta.date : new Date().toISOString().slice(0, 10);
  const title = String(meta.title || "").trim() || "Untitled";

  const works = readJson(worksFile);
  const slug = nextSlug(works, title);
  const rel = `${meta.series}/${date}_${slug}.jpg`;
  const out = path.join(root, "src/images", rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });

  let format;
  try { format = (await sharp(buf).metadata()).format; } catch { format = null; }
  if (!FORMATS.has(format)) throw new Error("Unsupported image format. Use JPG, PNG, WebP, AVIF or TIFF.");

  const info = await sharp(buf).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88, mozjpeg: true }).toFile(out);

  const entry = {
    slug, title, series: meta.series, date, medium, size: String(meta.size || "").trim(),
    image: rel, ratio: `${info.width}/${info.height}`, alt, note: String(meta.note || "").trim(),
    tags: [medium.toLowerCase()], status: "", buyUrl: "",
  };
  const link = String(meta.linkUrl || "").trim();
  if (/^https:\/\//.test(link)) { entry.linkUrl = link; entry.linkLabel = String(meta.linkLabel || "").trim() || "Listen"; }
  works.push(entry);
  fs.writeFileSync(worksFile, JSON.stringify(works, null, 2) + "\n");
  return { slug, image: rel };
};

const localHost = (h) => h === "localhost" || h === "127.0.0.1";

const server = http.createServer(async (req, res) => {
  try {
    const host = (req.headers.host || "").split(":")[0];
    const url = new URL(req.url, "http://localhost");
    const local = localHost(host);
    if (!local && !PHONE) return send(res, 403, { error: "Local only" });

    if (req.method === "GET" && url.pathname === "/") {
      if (!local && url.searchParams.get("key") !== TOKEN) return send(res, 403, "This link is not valid. Use the link shown on the computer.", "text/plain");
      const page = fs.readFileSync(path.join(here, "index.html"), "utf8").replace("__TOKEN__", TOKEN);
      return send(res, 200, page, "text/html");
    }

    const font = { "/fonts/inter-tight.woff2": "@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2", "/fonts/mono.woff2": "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2" }[url.pathname];
    if (req.method === "GET" && font) {
      res.writeHead(200, { "Content-Type": "font/woff2", "Cache-Control": "max-age=86400" });
      return res.end(fs.readFileSync(path.join(root, "node_modules", font)));
    }

    if (req.headers["x-admin"] !== TOKEN) return send(res, 403, { error: "Forbidden" });

    if (req.method === "GET" && url.pathname === "/api/config") {
      const series = readJson(seriesFile).filter((s) => KINDS[s.slug]).map((s) => ({ slug: s.slug, title: s.title, medium: KINDS[s.slug].medium }));
      const works = readJson(worksFile);
      const mediums = [...new Set(works.map((w) => w.medium).filter(Boolean))].sort();
      return send(res, 200, { series, mediums, count: works.length });
    }

    if (req.method === "GET" && url.pathname === "/api/video") {
      const id = videoId(url.searchParams.get("url"));
      if (!id) return send(res, 400, { error: "That link is not supported. Use a YouTube link." });
      const works = readJson(worksFile);
      if (works.some((w) => w.youtubeId === id)) return send(res, 400, { error: "That video is already on the site." });
      return send(res, 200, await lookupVideo(id));
    }

    if (req.method === "POST" && url.pathname === "/api/add-video") {
      const meta = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      return send(res, 200, await addVideo(meta));
    }

    if (req.method === "POST" && url.pathname === "/api/add") {
      const meta = JSON.parse(decodeURIComponent(req.headers["x-meta"] || "{}"));
      const buf = await readBody(req);
      return send(res, 200, await addWork(buf, meta));
    }

    if (req.method === "POST" && url.pathname === "/api/publish") {
      const status = await git(["status", "--porcelain", "--", "src/images", "src/_data/works.json"]);
      if (!status.out) return send(res, 200, { message: "Nothing new to publish." });
      const a = await git(["add", "--", "src/images", "src/_data/works.json"]);
      if (!a.ok) return send(res, 500, { error: a.out });
      const c = await git(["commit", "-m", "Add new art"]);
      if (!c.ok) return send(res, 500, { error: c.out });
      const p = await git(["push"]);
      if (!p.ok) return send(res, 500, { error: "Saved and committed, but the push failed:\n" + p.out });
      return send(res, 200, { message: "New work will appear on the site in a couple of minutes." });
    }

    send(res, 404, { error: "Not found" });
  } catch (e) {
    send(res, 400, { error: e.message || String(e) });
  }
});

const lan = () => Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === "IPv4" && !n.internal);

server.listen(PORT, PHONE ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`On this computer:  http://localhost:${PORT}`);
  if (PHONE) {
    const n = lan();
    console.log(n ? `On your phone (same Wi-Fi):  http://${n.address}:${PORT}/?key=${TOKEN}` : "No Wi-Fi network found for phone mode.");
  }
});
