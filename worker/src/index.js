const enc = new TextEncoder();
const SESSION_DAYS = 14;
const MAX_ADDS = 15;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const SERIES = { watercolors: "Watercolor", "album-art": "Album cover", video: "Video" };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
const fail = (message, status = 400) => json({ error: message }, status);

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const hmacKey = (secret, usage) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage);
const sign = async (secret, text) => b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret, ["sign"]), enc.encode(text)));

const sameSecret = async (secret, a, b) => {
  const key = await hmacKey(secret, ["sign"]);
  const [x, y] = await Promise.all([crypto.subtle.sign("HMAC", key, enc.encode(a)), crypto.subtle.sign("HMAC", key, enc.encode(b))]);
  return crypto.subtle.timingSafeEqual(x, y);
};

const makeSession = async (env) => {
  const payload = b64url(enc.encode(JSON.stringify({ exp: Date.now() + SESSION_DAYS * 86400000 })));
  return payload + "." + (await sign(env.SESSION_SECRET, payload));
};

const readSession = async (env, request) => {
  const m = /(?:^|;\s*)session=([^;]+)/.exec(request.headers.get("Cookie") || "");
  if (!m) return false;
  const [payload, mac] = m[1].split(".");
  if (!payload || !mac) return false;
  const ok = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET, ["verify"]), fromB64url(mac), enc.encode(payload)).catch(() => false);
  if (!ok) return false;
  try { return JSON.parse(new TextDecoder().decode(fromB64url(payload))).exp > Date.now(); } catch { return false; }
};

const cookie = (value, maxAge) => `session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

const gh = async (env, path, init = {}) => {
  const base = env.GITHUB_API || "https://api.github.com";
  const res = await fetch(base + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "sadiejune-admin",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
  return res;
};

const ghJson = async (env, path, init) => {
  const res = await gh(env, path, init);
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`GitHub ${res.status}: ${text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
};

const readRepoJson = async (env, file) => {
  const res = await gh(env, `/repos/${env.GITHUB_REPO}/contents/${file}?ref=${env.GITHUB_BRANCH}`, { headers: { Accept: "application/vnd.github.raw+json" } });
  if (!res.ok) throw new Error("Could not read the site data (" + res.status + ")");
  return JSON.parse(await res.text());
};

const readWorks = (env) => readRepoJson(env, "src/_data/works.json");

const readPosts = async (env) => {
  const res = await gh(env, `/repos/${env.GITHUB_REPO}/contents/src/_data/posts.json?ref=${env.GITHUB_BRANCH}`, { headers: { Accept: "application/vnd.github.raw+json" } });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error("Could not read the blog data (" + res.status + ")");
  return JSON.parse(await res.text());
};

const commitFiles = async (env, { message, upserts, deletes }) => {
  const repo = `/repos/${env.GITHUB_REPO}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ref = await ghJson(env, `${repo}/git/ref/heads/${env.GITHUB_BRANCH}`);
    const head = ref.object.sha;
    const commit = await ghJson(env, `${repo}/git/commits/${head}`);
    const tree = [];
    for (const f of upserts) {
      if (f.text !== undefined) tree.push({ path: f.path, mode: "100644", type: "blob", content: f.text });
      else {
        const blob = await ghJson(env, `${repo}/git/blobs`, { method: "POST", body: JSON.stringify({ content: f.base64, encoding: "base64" }) });
        tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
      }
    }
    for (const path of deletes) tree.push({ path, mode: "100644", type: "blob", sha: null });
    const newTree = await ghJson(env, `${repo}/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: commit.tree.sha, tree }) });
    const newCommit = await ghJson(env, `${repo}/git/commits`, { method: "POST", body: JSON.stringify({ message, tree: newTree.sha, parents: [head] }) });
    try {
      await ghJson(env, `${repo}/git/refs/heads/${env.GITHUB_BRANCH}`, { method: "PATCH", body: JSON.stringify({ sha: newCommit.sha }) });
      return newCommit.sha;
    } catch (e) {
      if (e.status !== 422 || attempt === 1) throw e;
    }
  }
};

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

const jpegSize = (bytes) => {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
    }
    i += 2 + len;
  }
  return null;
};

const decodeImage = (base64) => {
  if (typeof base64 !== "string" || !base64) throw new Error("Missing image data.");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error("An image is too large.");
  const size = jpegSize(bytes);
  if (!size || !size.width || !size.height) throw new Error("An image was not a valid JPEG.");
  return size;
};

const cleanDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date().toISOString().slice(0, 10);
const text = (v, max) => String(v || "").trim().slice(0, max);

const buildImageEntry = (works, add, adds, seriesMap) => {
  const series = add.series;
  if (!seriesMap[series] || series === "video") throw new Error("Choose a category.");
  const alt = text(add.alt, 600);
  if (alt.length < 3) throw new Error(alt ? "Make the description a bit longer." : "Add a description.");
  const size = decodeImage(add.image);
  const title = text(add.title, 120) || "Untitled";
  const date = cleanDate(add.date);
  const medium = text(add.medium, 80) || seriesMap[series].medium || SERIES[series] || "Artwork";
  const slug = nextSlug([...works, ...adds.map((a) => a.entry)], title);
  const rel = `${series}/${date}_${slug}.jpg`;
  const entry = {
    slug, title, series, date, medium, size: "", image: rel, ratio: `${size.width}/${size.height}`,
    alt, note: text(add.note, 1000), tags: [medium.toLowerCase()], status: "", buyUrl: "",
  };
  const link = text(add.linkUrl, 500);
  if (/^https:\/\//.test(link)) { entry.linkUrl = link; entry.linkLabel = text(add.linkLabel, 60) || "Listen"; }
  return { entry, file: { path: "src/images/" + rel, base64: add.image } };
};

const buildVideoEntry = (works, add, adds) => {
  const id = String(add.id || "");
  if (!/^[\w-]{11}$/.test(id)) throw new Error("That link is not supported. Use a YouTube link.");
  if ([...works, ...adds.map((a) => a.entry)].some((w) => w.youtubeId === id)) throw new Error("That video is already on the site.");
  const title = text(add.title, 160);
  if (!title) throw new Error("Add a title.");
  const seconds = Math.round(Number(add.seconds) || 0);
  if (!seconds || seconds > 86400) throw new Error("Add the video length.");
  const size = decodeImage(add.image);
  const date = cleanDate(add.date);
  const medium = text(add.medium, 80) || "Video";
  const slug = nextSlug([...works, ...adds.map((a) => a.entry)], title);
  const rel = `video/${id}.jpg`;
  const tags = ["video"];
  if (medium.toLowerCase() !== "video") tags.push(medium.toLowerCase());
  const entry = {
    slug, title, series: "video", date, medium, size: "", image: rel, ratio: `${size.width}/${size.height}`,
    alt: `Still from the video “${title}”`, note: text(add.note, 1000), tags, status: "", buyUrl: "", youtubeId: id, duration: seconds,
  };
  return { entry, file: { path: "src/images/" + rel, base64: add.image } };
};

const DEFAULT_PAGES = { home: { label: "Most Recent", theme: "charcoal", color: "" }, about: { label: "About", theme: "ink", color: "" }, blog: { label: "Blog", theme: "ink", color: "" } };
const SITE_TEXT = { name: 80, tagline: 300, location: 80, aboutHello: 60, aboutAsk: 200, headshotAlt: 400 };
const RESERVED = ["about", "work", "series", "admin", "api", "assets", "img", "css", "js", "fonts"];
const FAVICON_FILES = ["favicon.ico", "favicon-32.png", "favicon-48.png", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

const colorFields = (target, input, themeKeys) => {
  const isHex = /^#[0-9a-fA-F]{6}$/.test(String(input.color || ""));
  if (isHex && !themeKeys.includes(input.theme)) {
    target.theme = "custom";
    target.color = String(input.color).toLowerCase();
  } else if (typeof input.theme === "string" && themeKeys.includes(input.theme)) {
    target.theme = input.theme;
    delete target.color;
  }
};

const applySectionEdit = (entry, input, themeKeys) => {
  if (typeof input.title === "string") {
    const title = text(input.title, 40);
    if (!title) throw new Error("A section name can't be empty.");
    entry.title = title;
  }
  colorFields(entry, input, themeKeys);
};

const applySitePatch = (site, patch, themeKeys = []) => {
  if (patch.pages && typeof patch.pages === "object") {
    site.pages = site.pages || {};
    for (const id of ["home", "about", "blog"]) {
      const input = patch.pages[id];
      if (!input) continue;
      const cur = { ...DEFAULT_PAGES[id], ...(site.pages[id] || {}) };
      if (typeof input.label === "string") {
        const label = text(input.label, 30);
        if (!label) throw new Error("A page name can't be empty.");
        cur.label = label;
      }
      colorFields(cur, input, themeKeys);
      if (!cur.color) cur.color = "";
      site.pages[id] = cur;
    }
  }
  for (const [key, max] of Object.entries(SITE_TEXT)) {
    if (typeof patch[key] !== "string") continue;
    const value = text(patch[key], max);
    if (key === "name" && !value) throw new Error("The name can't be empty.");
    site[key] = value;
  }
  if (typeof patch.email === "string") {
    const email = text(patch.email, 120);
    if (email && !/^[^@ ]+@[^@ ]+[.][^@ ]+$/.test(email)) throw new Error("That email address doesn't look right.");
    site.email = email;
  }
  if (Array.isArray(patch.bio)) {
    const bio = patch.bio.slice(0, 12).map((p) => text(p, 4000));
    while (bio.length < 2) bio.push("");
    while (bio.length > 2 && !bio[bio.length - 1]) bio.pop();
    site.bio = bio;
  }
  if (Array.isArray(patch.socials)) {
    site.socials = patch.socials.slice(0, 12).map((s) => ({ label: text(s && s.label, 40), url: text(s && s.url, 300) })).filter((s) => s.label || s.url);
    for (const s of site.socials) {
      if (!s.label) throw new Error("Give each link a name.");
      if (s.url && !/^https:[/][/]/.test(s.url)) throw new Error("Links must start with https://");
    }
  }
};

const buildSeries = (input, taken, themes) => {
  const title = text(input && input.title, 40);
  if (!title) throw new Error("Give the section a name.");
  const base = slugify(title) || "section";
  let slug = base, i = 2;
  while (taken.has(slug) || RESERVED.includes(slug)) slug = base + "-" + i++;
  taken.add(slug);
  const custom = /^#[0-9a-fA-F]{6}$/.test(String(input.color || "")) && !themes.includes(input.theme);
  const theme = custom ? "custom" : (themes.includes(input.theme) ? input.theme : "charcoal");
  const entry = { slug, title, medium: text(input.medium, 80) || title, years: "", theme, intro: text(input.intro, 300) };
  if (custom) entry.color = String(input.color).toLowerCase();
  return entry;
};

const rawBytes = (base64, max) => {
  if (typeof base64 !== "string" || !base64) throw new Error("A file was empty.");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (bytes.length > max) throw new Error("A file is too large.");
  return bytes;
};

const headshotRatio = (asset) => {
  const size = decodeImage(asset.base64);
  return `${size.width}/${size.height}`;
};

const buildAsset = (asset, site) => {
  const kind = asset.kind;
  if (kind === "headshot") {
    decodeImage(asset.base64);
    return { path: "src/images/" + ((site && site.headshot) || "headshot.jpg"), base64: asset.base64 };
  }
  if (kind === "logo") {
    decodeImage(asset.base64);
    return { path: "src/assets/logo.jpg", base64: asset.base64 };
  }
  if (kind === "favicon") {
    const name = String(asset.name || "");
    if (!FAVICON_FILES.includes(name)) throw new Error("Unknown icon file.");
    const bytes = rawBytes(asset.base64, 2 * 1024 * 1024);
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const ico = bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0;
    if (name.endsWith(".ico") ? !ico : !png) throw new Error("An icon file was not valid.");
    return { path: "src/assets/icons/" + name, base64: asset.base64 };
  }
  throw new Error("Unknown file.");
};

const BLOG_DIR = "/media/blog/";
const BUILD = Date.now().toString(36);

const uniquePostSlug = (list, title) => {
  const base = slugify(title) || "post";
  const taken = new Set(list.map((x) => x.slug));
  let slug = base, i = 2;
  while (taken.has(slug)) slug = base + "-" + i++;
  return slug;
};

const buildPost = (list, input) => {
  const existing = input.slug ? list.find((x) => x.slug === input.slug) : null;
  if (input.slug && !existing) throw new Error("That post no longer exists.");
  const title = text(input.title, 120);
  if (!title) throw new Error("Give the post a title.");
  let body = String(input.body || "").replace(/\r\n/g, "\n").trim();
  if (!body) throw new Error("Write something in the post.");
  if (body.length > 80000) throw new Error("That post is too long.");
  const date = cleanDate(input.date);
  const slug = existing ? existing.slug : uniquePostSlug(list, title);
  const files = [];
  const deletes = [];

  const images = Array.isArray(input.images) ? input.images.slice(0, 12) : [];
  for (const img of images) {
    const id = String((img && img.id) || "");
    if (!/^[a-zA-Z0-9]{1,40}$/.test(id)) throw new Error("An image in the post is not valid.");
    decodeImage(img.base64);
    const file = slug + "-" + crypto.randomUUID().slice(0, 8) + ".jpg";
    files.push({ path: "src" + BLOG_DIR + file, base64: img.base64 });
    body = body.split("blogimg:" + id).join(BLOG_DIR + file);
  }
  if (body.includes("blogimg:")) throw new Error("An image in the post could not be saved.");

  let cover = existing ? existing.cover || "" : "";
  if (input.cover && input.cover.base64) {
    decodeImage(input.cover.base64);
    const file = slug + "-cover-" + crypto.randomUUID().slice(0, 8) + ".jpg";
    files.push({ path: "src" + BLOG_DIR + file, base64: input.cover.base64 });
    cover = BLOG_DIR + file;
  } else if (input.cover === null) cover = "";

  const media = [...new Set([...(body.match(/\/media\/blog\/[A-Za-z0-9._-]+[.]jpg/g) || []), ...(cover ? [cover] : [])])];
  if (existing) for (const old of existing.media || []) if (old.startsWith(BLOG_DIR) && !media.includes(old)) deletes.push("src" + old);

  const entry = { slug, title, date, summary: text(input.summary, 300), cover, body, media };
  const next = existing ? list.map((x) => (x.slug === slug ? entry : x)) : [...list, entry];
  return { list: next, files, deletes, isNew: !existing };
};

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
  const out = { id, title: "", seconds: 0, date: "", embeddable: true };
  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9" } });
    const html = await r.text();
    const m = html.match(/var ytInitialPlayerResponse = (\{.*?\});(?:var |<\/script>)/s);
    if (m) {
      const p = JSON.parse(m[1]);
      const d = p.videoDetails || {};
      const mf = (p.microformat && p.microformat.playerMicroformatRenderer) || {};
      const status = p.playabilityStatus && p.playabilityStatus.status;
      if (d.title && status === "OK") {
        out.title = d.title;
        out.seconds = Number(d.lengthSeconds) || 0;
        out.date = String(mf.publishDate || mf.uploadDate || "").slice(0, 10);
        out.embeddable = mf.isEmbeddable !== false;
      } else if (status && status !== "OK") out.unavailable = status;
    }
  } catch {}
  if (!out.title && !out.unavailable) {
    try {
      const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id));
      if (r.ok) out.title = String((await r.json()).title || "");
      else if (r.status === 401) out.embeddable = false;
      else if (r.status === 404 || r.status === 400) out.unavailable = "NOT_FOUND";
    } catch {}
  }
  return out;
};

const allowedOrigin = (env, request) => {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const site = (env.SITE_URL || "https://sadiejune.com").replace(/[/]$/, "");
  const list = [site, site.replace("://", "://www."), ...String(env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)];
  return list.includes(origin) ? origin : null;
};

const withCors = (env, request, res) => {
  const origin = allowedOrigin(env, request);
  if (!origin) return res;
  const out = new Response(res.body, res);
  out.headers.set("Access-Control-Allow-Origin", origin);
  out.headers.set("Access-Control-Allow-Credentials", "true");
  out.headers.append("Vary", "Origin");
  return out;
};

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const base32Decode = (input) => {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return new Uint8Array(out);
};

const hotp = async (key, counter) => {
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setBigUint64(0, BigInt(counter));
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, msg));
  const o = h[19] & 15;
  const bin = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 1000000).padStart(6, "0");
};

const matchTotp = async (env, code) => {
  if (!/^[0-9]{6}$/.test(code)) return null;
  const key = base32Decode(env.TOTP_SECRET);
  const step = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) if ((await hotp(key, step + d)) === code) return step + d;
  return null;
};

const login = async (env, request) => {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const key = "fail:" + ip;
  const count = env.LOGINS ? Number(await env.LOGINS.get(key)) || 0 : 0;
  if (count >= 8) return fail("Too many attempts. Try again in 15 minutes.", 429);
  let body;
  try { body = await request.json(); } catch { return fail("Bad request."); }
  let passwordOk = false;
  if (typeof body.password === "string") {
    for (const known of [env.ADMIN_PASSWORD, env.ADMIN_PASSWORD_2]) {
      if (known && await sameSecret(env.SESSION_SECRET, body.password, known)) passwordOk = true;
    }
  }
  let step = null, codeOk = true;
  if (env.TOTP_SECRET) {
    step = await matchTotp(env, String(body.code || "").replace(/[^0-9]/g, ""));
    const last = env.LOGINS ? Number(await env.LOGINS.get("totp:last")) || 0 : 0;
    codeOk = step !== null && step > last;
  }
  if (!passwordOk || !codeOk) {
    if (env.LOGINS) await env.LOGINS.put(key, String(count + 1), { expirationTtl: 900 });
    await new Promise((r) => setTimeout(r, 800));
    return fail(env.TOTP_SECRET ? "Wrong password or code." : "Wrong password.", 401);
  }
  if (step !== null && env.LOGINS) await env.LOGINS.put("totp:last", String(step));
  if (env.LOGINS && count) await env.LOGINS.delete(key);
  return json({ ok: true }, 200, { "Set-Cookie": cookie(await makeSession(env), SESSION_DAYS * 86400) });
};

const api = async (request, env, url) => {
  const path = url.pathname;
  if (path === "/api/login" && request.method === "OPTIONS") {
    const origin = allowedOrigin(env, request);
    if (!origin) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600", Vary: "Origin" } });
  }
  if (path === "/api/login" && request.method === "POST") {
    if (request.headers.get("Origin") && !allowedOrigin(env, request) && new URL(request.headers.get("Origin")).host !== url.host) return fail("Forbidden", 403);
    return withCors(env, request, await login(env, request));
  }
  if (path === "/api/logout" && request.method === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });

  if (!(await readSession(env, request))) return fail("Please sign in.", 401);
  if (request.method !== "GET" && request.headers.get("X-Requested-With") !== "admin") return fail("Forbidden", 403);

  if (path === "/api/session") return json({ ok: true, site: env.SITE_URL });

  if (path === "/api/video" && request.method === "GET") {
    const id = videoId(url.searchParams.get("url"));
    if (!id) return fail("That link is not supported. Use a YouTube link.");
    const works = await readWorks(env);
    if (works.some((w) => w.youtubeId === id)) return fail("That video is already on the site.");
    return json(await lookupVideo(id));
  }

  if (path === "/api/thumb" && request.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!/^[\w-]{11}$/.test(id)) return fail("Bad id.");
    for (const name of ["maxresdefault", "sddefault", "mqdefault"]) {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`);
      if (r.ok) {
        const buf = await r.arrayBuffer();
        if (buf.byteLength > 2000) return new Response(buf, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
      }
    }
    return fail("Could not get the video thumbnail. Check that the video is public or unlisted.");
  }

  if (path === "/api/series" && request.method === "GET") {
    const [series, themes, allWorks] = await Promise.all([readRepoJson(env, "src/_data/series.json"), readRepoJson(env, "src/_data/themes.json"), readWorks(env)]);
    return json({ series: series.map((s) => ({ slug: s.slug, title: s.title, medium: s.medium, theme: s.theme, color: s.color || "", count: allWorks.filter((w) => w.series === s.slug).length })), themes });
  }

  if (path === "/api/posts" && request.method === "GET") {
    return json(await readPosts(env));
  }

  if (path === "/api/site" && request.method === "GET") {
    const site = await readRepoJson(env, "src/_data/site.json");
    const pick = {};
    for (const key of ["name", "tagline", "location", "email", "bio", "socials", "aboutHello", "aboutAsk", "headshotAlt", "pages"]) pick[key] = site[key];
    return json(pick);
  }

  if (path === "/api/publish" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return fail("Bad request."); }
    const adds = Array.isArray(body.adds) ? body.adds : [];
    const removes = Array.isArray(body.removes) ? body.removes.map(String) : [];
    const patch = body.site && typeof body.site === "object" ? body.site : null;
    const assets = Array.isArray(body.assets) ? body.assets : [];
    const newSeries = Array.isArray(body.newSeries) ? body.newSeries : [];
    const removeSeries = Array.isArray(body.removeSeries) ? body.removeSeries.map(String) : [];
    const updateSeries = Array.isArray(body.updateSeries) ? body.updateSeries : [];
    const postsIn = Array.isArray(body.posts) ? body.posts : [];
    const removePosts = Array.isArray(body.removePosts) ? body.removePosts.map(String) : [];
    if (!adds.length && !removes.length && !patch && !assets.length && !newSeries.length && !removeSeries.length && !updateSeries.length && !postsIn.length && !removePosts.length) return fail("Nothing to publish.");
    const blogImages = postsIn.reduce((n, p) => n + ((p && Array.isArray(p.images) ? p.images.length : 0) + (p && p.cover && p.cover.base64 ? 1 : 0)), 0);
    if (blogImages > 16 || postsIn.length > 5) return fail("Publish fewer blog posts or pictures at once.");
    if (adds.length > MAX_ADDS) return fail(`Publish at most ${MAX_ADDS} new pieces at a time.`);
    if (assets.length > 8 || newSeries.length > 5) return fail("Too many changes at once.");

    const upserts = [];
    const deletes = [];
    const messageParts = [];
    const sections = [];
    const tempToSlug = {};

    try {
      let seriesList = null;
      if (adds.length || newSeries.length || removeSeries.length || updateSeries.length) seriesList = await readRepoJson(env, "src/_data/series.json");

      if (newSeries.length) {
        const themes = Object.keys(await readRepoJson(env, "src/_data/themes.json"));
        const taken = new Set(seriesList.map((s) => s.slug));
        for (const input of newSeries) {
          const entry = buildSeries(input, taken, themes);
          seriesList.push(entry);
          sections.push(entry.slug);
          tempToSlug[String(input.tempId)] = entry.slug;
        }
        messageParts.push(newSeries.length === 1 ? "add 1 section" : `add ${newSeries.length} sections`);
      }

      let works = null;
      if (adds.length || removes.length || removeSeries.length) {
        works = await readWorks(env);
        for (const slug of removes) {
          const w = works.find((x) => x.slug === slug);
          if (!w) continue;
          works = works.filter((x) => x.slug !== slug);
          if (w.image && !works.some((x) => x.image === w.image)) deletes.push("src/images/" + w.image);
        }
        for (const slug of removeSeries) {
          for (const w of works.filter((x) => x.series === slug)) if (w.image) deletes.push("src/images/" + w.image);
          works = works.filter((x) => x.series !== slug);
        }
        if (removeSeries.length) {
          seriesList = seriesList.filter((x) => !removeSeries.includes(x.slug));
          messageParts.push(removeSeries.length === 1 ? "remove 1 section" : `remove ${removeSeries.length} sections`);
        }
        const seriesMap = {};
        for (const s of seriesList || []) seriesMap[s.slug] = { medium: s.medium };
        const built = [];
        for (const raw of adds) {
          const add = raw || {};
          if (typeof add.series === "string" && add.series.startsWith("new:")) add.series = tempToSlug[add.series.slice(4)] || "";
          built.push(add.kind === "video" ? buildVideoEntry(works, add, built) : buildImageEntry(works, add, built, seriesMap));
        }
        works = [...works, ...built.map((b) => b.entry)];
        upserts.push({ path: "src/_data/works.json", text: JSON.stringify(works, null, 2) + "\n" }, ...built.map((b) => b.file));
        if (built.length) messageParts.push(built.length === 1 ? "add 1 work" : `add ${built.length} works`);
        if (removes.length) messageParts.push(removes.length === 1 ? "remove 1 work" : `remove ${removes.length} works`);
      }

      if (updateSeries.length) {
        const themeKeys = Object.keys(await readRepoJson(env, "src/_data/themes.json"));
        for (const input of updateSeries) {
          const entry = seriesList.find((x) => x.slug === (input && input.slug));
          if (entry) applySectionEdit(entry, input, themeKeys);
        }
        messageParts.push("update sections");
      }
      if (newSeries.length || removeSeries.length || updateSeries.length) upserts.push({ path: "src/_data/series.json", text: JSON.stringify(seriesList, null, 2) + "\n" });

      if (postsIn.length || removePosts.length) {
        let list = await readPosts(env);
        for (const slug of removePosts) {
          const gone = list.find((x) => x.slug === slug);
          if (!gone) continue;
          list = list.filter((x) => x.slug !== slug);
          for (const m of gone.media || []) if (String(m).startsWith(BLOG_DIR)) deletes.push("src" + m);
        }
        let created = 0, edited = 0;
        for (const input of postsIn) {
          const built = buildPost(list, input || {});
          list = built.list;
          upserts.push(...built.files);
          deletes.push(...built.deletes);
          if (built.isNew) created++; else edited++;
        }
        upserts.push({ path: "src/_data/posts.json", text: JSON.stringify(list, null, 2) + "\n" });
        if (created) messageParts.push(created === 1 ? "add 1 post" : `add ${created} posts`);
        if (edited) messageParts.push(edited === 1 ? "update 1 post" : `update ${edited} posts`);
        if (removePosts.length) messageParts.push(removePosts.length === 1 ? "remove 1 post" : `remove ${removePosts.length} posts`);
      }

      const wantsSite = patch || assets.some((a) => a && a.kind === "headshot");
      if (wantsSite) {
        const site = await readRepoJson(env, "src/_data/site.json");
        if (patch) {
          const themeKeys = patch.pages ? Object.keys(await readRepoJson(env, "src/_data/themes.json")) : [];
          applySitePatch(site, patch, themeKeys);
          messageParts.push("update site text");
        }
        for (const asset of assets) {
          if (asset && asset.kind === "headshot") { site.headshotRatio = headshotRatio(asset); site.headshotPos = "50% 50%"; }
        }
        upserts.push({ path: "src/_data/site.json", text: JSON.stringify(site, null, 2) + "\n" });
        for (const asset of assets) {
          if (asset && asset.kind === "headshot") upserts.push(buildAsset(asset, site));
        }
        if (assets.some((a) => a && a.kind === "headshot")) messageParts.push("update picture");
      }
      for (const asset of assets) {
        if (asset && asset.kind !== "headshot") upserts.push(buildAsset(asset, null));
      }
      if (assets.some((a) => a && a.kind === "logo")) messageParts.push("update logo");
      if (assets.some((a) => a && a.kind === "favicon")) messageParts.push("update favicon");
    } catch (e) { return fail(e.message); }

    const message = messageParts.join(", ").replace(/^./, (c) => c.toUpperCase());
    try {
      await commitFiles(env, { message, upserts, deletes: [...new Set(deletes)] });
    } catch (e) { return fail("Could not publish: " + e.message, 502); }
    return json({ ok: true, removed: removes, sections, removedSections: removeSeries });
  }

  return fail("Not found", 404);
};

const baseHeaders = (res) => {
  const out = new Response(res.body, res);
  out.headers.set("X-Content-Type-Options", "nosniff");
  out.headers.set("X-Frame-Options", "DENY");
  out.headers.set("Referrer-Policy", "same-origin");
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
};

const secureApi = (res) => {
  const out = baseHeaders(res);
  out.headers.set("Cache-Control", "no-store");
  out.headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  return out;
};

const proxySite = async (request, env, url) => {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  if (!(await readSession(env, request))) {
    const home = (env.SITE_URL || "https://sadiejune.com").replace(/[/]$/, "");
    return baseHeaders(new Response(null, { status: 302, headers: { Location: home + url.pathname + url.search } }));
  }
  const origin = env.SITE_ORIGIN || "https://sadiejune.com";
  const headers = new Headers();
  for (const h of ["Accept", "Accept-Language", "Range"]) if (request.headers.get(h)) headers.set(h, request.headers.get(h));
  const isFile = /[.][a-z0-9]+$/i.test(url.pathname);
  const fresh = isFile ? url.search : (url.search ? url.search + "&" : "?") + "_=" + Date.now();
  const upstream = await fetch(origin + url.pathname + fresh, { method: request.method, headers, redirect: "manual", cf: isFile ? { cacheEverything: true, cacheTtl: 60 } : { cacheTtl: 0, cacheEverything: false } });

  if (upstream.status >= 300 && upstream.status < 400) {
    const loc = upstream.headers.get("Location") || "/";
    const res = new Response(null, { status: upstream.status, headers: { Location: loc.startsWith(origin) ? loc.slice(origin.length) || "/" : loc } });
    return baseHeaders(res);
  }

  const type = upstream.headers.get("Content-Type") || "";
  if (!type.includes("text/html")) return baseHeaders(upstream);

  const v = "?v=" + BUILD;
  const rewritten = new HTMLRewriter()
    .on("head", { element(e) { e.append('<link rel="stylesheet" href="/admin-ui/admin-ui.css' + v + '">', { html: true }); } })
    .on("body", { element(e) { e.append('<script src="/admin-ui/markdown-it.min.js' + v + '" defer></script><script src="/admin-ui/admin-blog.js' + v + '" defer></script><script src="/admin-ui/admin-ui.js' + v + '" defer></script>', { html: true }); } })
    .transform(upstream);
  const out = baseHeaders(rewritten);
  out.headers.set("Cache-Control", "no-store");
  return out;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return secureApi(await api(request, env, url));
      if (url.pathname.startsWith("/admin-ui/")) { const r = baseHeaders(await env.ASSETS.fetch(request)); const o = new Response(r.body, r); o.headers.set("Cache-Control", "no-cache"); return o; }
      return await proxySite(request, env, url);
    } catch (e) {
      return secureApi(fail("Something went wrong: " + (e.message || e), 500));
    }
  },
};
