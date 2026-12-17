(() => {
  const RM_KEY = "adm-remove";
  const TITLES_KEY = "adm-remove-titles";
  const POS_KEY = "adm-bar-pos";
  const MIN_KEY = "adm-bar-min";
  const MAX_SIDE = 2400;
  const OK_EXT = /\.(jpe?g|png|webp|avif)$/i;
  const OK_TYPE = /^image\/(jpeg|png|webp|avif)$/;
  const FALLBACK_SERIES = [{ slug: "watercolors", title: "Watercolors" }, { slug: "album-art", title: "Album Art" }];
  const LABELS = { name: "Name", tagline: "Tagline", location: "Place", aboutHello: "Heading", aboutAsk: "Note under the links" };

  let items = [];
  let removals = new Set(JSON.parse(sessionStorage.getItem(RM_KEY) || "[]"));
  let removalTitles = JSON.parse(sessionStorage.getItem(TITLES_KEY) || "{}");
  let busy = false;
  let seriesList = [];
  let themeMap = {};
  let newSections = [];
  let removedSections = new Set();
  let newParas = new Set();
  let sectionEdits = {};
  let pendingPosts = [];
  let postRemovals = new Set(JSON.parse(sessionStorage.getItem("adm-remove-posts") || "[]"));
  let postTitles = JSON.parse(sessionStorage.getItem("adm-remove-post-titles") || "{}");
  let blog = null;
  let sectionIndex = {};
  let baseTheme = null;
  let edits = {};
  let siteExtra = {};
  let assets = {};
  let siteLoaded = null;
  let bar, panel, shade, list, countEl, publishBtn, addBtn, sitePanel, reviewPanel;
  const orig = {};
  const onAbout = !!document.querySelector("[data-about]");

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    n.append(...kids);
    return n;
  };

  const api = async (path, opts = {}) => {
    const res = await fetch(path, { ...opts, credentials: "same-origin", headers: { "X-Requested-With": "admin", ...(opts.headers || {}) } });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      const err = new Error(j.error || "Something went wrong.");
      err.status = res.status;
      throw err;
    }
    return res;
  };
  const apiJson = async (path, opts) => (await api(path, opts)).json();

  const toast = (text) => {
    const t = el("div", { class: "adm-toast", role: "status" }, text);
    document.body.append(t);
    setTimeout(() => t.remove(), 5000);
  };

  const modal = (build) => {
    const box = el("div", { class: "adm-box", role: "dialog", "aria-modal": "true" });
    const wrap = el("div", { class: "adm-modal" }, box);
    document.body.append(wrap);
    const close = () => wrap.remove();
    build(box, close);
    return close;
  };

  const confirmBox = (title, text, yesLabel) => new Promise((resolve) => {
    modal((box, close) => {
      box.append(
        el("h2", {}, title), el("p", {}, text),
        el("button", { class: "adm-btn solid", type: "button", onclick: () => { close(); resolve(true); } }, yesLabel),
        el("button", { class: "adm-btn", type: "button", onclick: () => { close(); resolve(false); } }, "Cancel"));
    });
  });

  const slugOf = (href) => { const m = /\/work\/([^/?#]+)/.exec(href || ""); return m ? decodeURIComponent(m[1]) : null; };
  const saveRemovals = () => {
    sessionStorage.setItem(RM_KEY, JSON.stringify([...removals]));
    sessionStorage.setItem(TITLES_KEY, JSON.stringify(removalTitles));
  };

  const removalCount = () => removals.size + removedSections.size + postRemovals.size;
  const newPostCount = () => pendingPosts.filter((p) => p.isNew).length;
  const editedPostCount = () => pendingPosts.filter((p) => !p.isNew).length;
  const savePostRemovals = () => {
    sessionStorage.setItem("adm-remove-posts", JSON.stringify([...postRemovals]));
    sessionStorage.setItem("adm-remove-post-titles", JSON.stringify(postTitles));
  };

  const editKeys = () => [...new Set([...Object.keys(edits), ...newParas])];

  const linksAdded = () => (siteExtra.socials && siteLoaded && siteExtra.socials.length > (siteLoaded.socials || []).length ? 1 : 0);

  const additionCount = () => items.length + newParas.size + newSections.length + linksAdded() + newPostCount();

  const changeCount = () => editKeys().length + Object.keys(siteExtra).length + Object.keys(assets).length + newSections.length + Object.keys(sectionEdits).length + editedPostCount();

  const refresh = () => {
    const parts = [];
    if (items.length + newPostCount()) parts.push((items.length + newPostCount()) + " new");
    if (removalCount()) parts.push(removalCount() + " removed");
    const changes = changeCount();
    if (changes) parts.push(changes + (changes === 1 ? " change" : " changes"));
    countEl.textContent = parts.join(" · ");
    countEl.hidden = parts.length === 0;
    publishBtn.hidden = parts.length === 0;
    publishBtn.disabled = busy;
    publishBtn.textContent = busy ? "Publishing..." : "Publish";
    publishBtn.classList.toggle("danger", removalCount() > 0 && !items.length && !changes);
    addBtn.classList.toggle("adm-off", removalCount() > 0);
    syncNav();
    if (reviewPanel) renderReview();
    document.querySelectorAll(".adm-x, .adm-here button").forEach((b) => b.classList.toggle("adm-off", additionCount() > 0 && !b.closest(".adm-gone")));
    document.querySelectorAll(".tile").forEach((t) => {
      const a = t.querySelector("a");
      const slug = a && slugOf(a.getAttribute("href"));
      const gone = !!slug && removals.has(slug);
      t.classList.toggle("adm-gone", gone);
      const x = t.querySelector(".adm-x");
      if (x) x.textContent = gone ? "Undo" : "Remove";
    });
    document.querySelectorAll(".post-item").forEach((li) => {
      const a = li.querySelector("a");
      li.classList.toggle("adm-gone", !!a && postRemovals.has(postSlugOf(a.getAttribute("href"))));
    });
    const postHere = document.querySelector("article.post .adm-postbar .danger");
    if (postHere) postHere.textContent = postRemovals.has(postSlugOf(location.pathname)) ? "Undo remove" : "Remove post";
    const pageBtn = document.querySelector(".piece .adm-here button");
    if (pageBtn) pageBtn.textContent = removals.has(slugOf(location.pathname)) ? "Undo remove" : "Remove this piece";
  };

  const titleOf = (slug) => {
    const tile = [...document.querySelectorAll(".tile")].find((t) => { const a = t.querySelector("a"); return a && slugOf(a.getAttribute("href")) === slug; });
    const name = tile && tile.querySelector(".cap b");
    const h1 = document.querySelector(".piece .info h1");
    return (name && name.textContent.trim()) || (h1 && h1.textContent.trim()) || "this piece";
  };

  const toggleRemoval = async (slug) => {
    if (removals.has(slug)) { removals.delete(slug); saveRemovals(); refresh(); return; }
    if (additionCount()) { toast("Publish or discard the new additions first. Adding and removing can't be published together."); return; }
    const ok = await confirmBox("Remove this piece?", "“" + titleOf(slug) + "” will be removed from the site when you publish.", "Remove");
    if (!ok) return;
    removals.add(slug);
    removalTitles[slug] = titleOf(slug);
    saveRemovals();
    refresh();
  };

  const navEl = () => document.querySelector(".rail nav");

  const aboutLink = () => [...(navEl() ? navEl().querySelectorAll("a") : [])].find((a) => a.getAttribute("href") === "/about/");

  const syncNav = () => {
    const nav = navEl();
    if (!nav) return;
    nav.querySelectorAll(".adm-newnav").forEach((n) => n.remove());
    const about = aboutLink();
    for (const n of newSections) {
      const a = el("a", { class: "adm-newnav", href: "#", title: "Appears when you publish" }, n.title);
      a.addEventListener("click", (e) => e.preventDefault());
      if (about) about.before(a); else nav.append(a);
    }
    nav.querySelectorAll('a[href^="/series/"]').forEach((a) => a.classList.toggle("adm-gone", removedSections.has(a.getAttribute("href").split("/")[2])));
  };

  const postSlugOf = (href) => { const m = /\/blog\/([^/?#]+)/.exec(href || ""); return m ? decodeURIComponent(m[1]) : null; };

  const openBlogEditor = (source) => {
    if (!blog && window.admBlog) {
      blog = window.admBlog.create({
        el, apiJson, toast, modal, confirmBox, pickFile, prepareImage, openBitmap, drawToCanvas, canvasBlob, toBase64,
        savePost: (post) => {
          const i = pendingPosts.findIndex((p) => p.id === post.id);
          if (i >= 0) pendingPosts[i] = post; else pendingPosts.push(post);
          refresh();
          toast("Post added. Publish it from the bar.");
        },
      });
    }
    if (blog) blog.open(source);
  };

  const startNewPost = () => {
    if (removalCount()) { toast("Publish or undo the removals first. Adding and removing can't be published together."); return; }
    closeAll();
    openBlogEditor();
  };

  const togglePostRemoval = async (slug, title) => {
    if (postRemovals.has(slug)) { postRemovals.delete(slug); savePostRemovals(); refresh(); return; }
    if (additionCount()) { toast("Publish or discard the new additions first. Adding and removing can't be published together."); return; }
    const ok = await confirmBox("Remove this post?", "\u201c" + title + "\u201d will be removed from the site when you publish.", "Remove");
    if (!ok) return;
    postRemovals.add(slug);
    postTitles[slug] = title;
    savePostRemovals();
    refresh();
  };

  const postBar = (slug, title) => el("div", { class: "adm-postbar" },
    el("button", { class: "adm-btn", type: "button", onclick: (e) => { e.preventDefault(); e.stopPropagation(); openBlogEditor(pendingPosts.find((p) => p.slug === slug) || { slug }); } }, "Edit"),
    el("button", { class: "adm-btn danger", type: "button", onclick: (e) => { e.preventDefault(); e.stopPropagation(); togglePostRemoval(slug, title); } }, "Remove post"));

  const decorateBlog = () => {
    const nav = navEl();
    if (nav && !nav.querySelector('a[href="/blog/"]')) {
      const about = aboutLink();
      const link = el("a", { class: "adm-blognav", href: "/blog/", title: "Only you see this link until there is a post" }, "Blog");
      if (about) about.before(link); else nav.append(link);
    }
    document.querySelectorAll(".post-item").forEach((li) => {
      const a = li.querySelector("a");
      const slug = a && postSlugOf(a.getAttribute("href"));
      if (!slug || li.querySelector(".adm-postbar")) return;
      const title = (li.querySelector("b") || {}).textContent || slug;
      li.append(postBar(slug, title));
    });
    const article = document.querySelector("article.post");
    const here = postSlugOf(location.pathname);
    if (article && here && !article.querySelector(".adm-postbar")) {
      article.prepend(postBar(here, (article.querySelector("h1") || {}).textContent || here));
    }
    const head = document.querySelector(".blog .head");
    if (head && !head.querySelector(".adm-newpost")) head.append(el("p", { class: "adm-newpost" }, el("button", { class: "adm-btn solid", type: "button", onclick: startNewPost }, "+ New post")));
  };

  const decorate = () => {
    document.querySelectorAll(".tile").forEach((t) => {
      const a = t.querySelector("a");
      const slug = a && slugOf(a.getAttribute("href"));
      if (!slug || t.querySelector(".adm-x")) return;
      t.append(el("button", { class: "adm-x", type: "button", onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleRemoval(slug); } }, "Remove"));
    });
    const slug = slugOf(location.pathname);
    const info = document.querySelector(".piece .info");
    if (slug && info && !info.querySelector(".adm-here")) {
      info.append(el("p", { class: "adm-here" }, el("button", { class: "adm-btn danger", type: "button", onclick: () => toggleRemoval(slug) }, "Remove this piece")));
    }
  };

  const toBase64 = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(new Error("Could not read the image."));
    r.readAsDataURL(blob);
  });
  const canvasBlob = (canvas, type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q));

  const drawToCanvas = (bitmap, w, h, crop, fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); }
    ctx.imageSmoothingQuality = "high";
    if (crop) ctx.drawImage(bitmap, crop.left, crop.top, crop.width, crop.height, 0, 0, w, h);
    else ctx.drawImage(bitmap, 0, 0, w, h);
    return canvas;
  };

  const drawToJpeg = async (bitmap, crop, maxSide = MAX_SIDE, fill = "#fff") => {
    const sw = crop ? crop.width : bitmap.width, sh = crop ? crop.height : bitmap.height;
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const canvas = drawToCanvas(bitmap, w, h, crop, fill);
    let blob = await canvasBlob(canvas, "image/jpeg", 0.88);
    if (blob.size > 5.5 * 1024 * 1024) blob = await canvasBlob(canvas, "image/jpeg", 0.72);
    if (!blob || blob.size > 5.5 * 1024 * 1024) throw new Error("That picture is too large.");
    return blob;
  };

  const openBitmap = async (file) => {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("This picture could not be opened."); }
  };

  const prepareImage = async (file, maxSide, fill) => {
    const bitmap = await openBitmap(file);
    const blob = await drawToJpeg(bitmap, null, maxSide, fill);
    bitmap.close();
    return { base64: await toBase64(blob), preview: URL.createObjectURL(blob) };
  };

  const prepareSquareLogo = async (file) => {
    const bitmap = await openBitmap(file);
    const side = Math.min(600, Math.max(bitmap.width, bitmap.height));
    const probe = drawToCanvas(bitmap, 1, 1, { left: 0, top: 0, width: 1, height: 1 }, null);
    const px = probe.getContext("2d").getImageData(0, 0, 1, 1).data;
    const fill = "rgb(" + px[0] + "," + px[1] + "," + px[2] + ")";
    const canvas = document.createElement("canvas");
    canvas.width = side; canvas.height = side;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, side, side);
    ctx.imageSmoothingQuality = "high";
    const scale = Math.min(side / bitmap.width, side / bitmap.height);
    const w = bitmap.width * scale, h = bitmap.height * scale;
    ctx.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h);
    bitmap.close();
    const blob = await canvasBlob(canvas, "image/jpeg", 0.9);
    return { base64: await toBase64(blob), preview: URL.createObjectURL(blob) };
  };

  const barRows = (data, w, h) => {
    const rowMax = (y) => { let m = 0; for (let x = 0; x < w; x++) m = Math.max(m, data[(y * w + x) * 4]); return m; };
    let top = 0, bottom = 0;
    while (top < h && rowMax(top) < 24) top++;
    while (bottom < h && rowMax(h - 1 - bottom) < 24) bottom++;
    return { top, bottom };
  };

  const prepareThumb = async (blob) => {
    const bitmap = await createImageBitmap(blob);
    let crop = null;
    if (bitmap.width === 640 && bitmap.height === 480) {
      const c = drawToCanvas(bitmap, bitmap.width, bitmap.height, null, null);
      const { top, bottom } = barRows(c.getContext("2d").getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      const t = top / c.height, b = bottom / c.height;
      if (t > 0.08 && t < 0.16 && b > 0.08 && b < 0.16) crop = { left: 0, top, width: c.width, height: c.height - top - bottom };
    }
    const out = await drawToJpeg(bitmap, crop);
    bitmap.close();
    return { base64: await toBase64(out), preview: URL.createObjectURL(out) };
  };

  const squarePng = async (bitmap, size) => {
    const side = Math.min(bitmap.width, bitmap.height);
    const crop = { left: Math.round((bitmap.width - side) / 2), top: Math.round((bitmap.height - side) / 2), width: side, height: side };
    return canvasBlob(drawToCanvas(bitmap, size, size, crop, null), "image/png");
  };

  const buildIco = (entries) => {
    const head = 6 + 16 * entries.length;
    const total = entries.reduce((n, e) => n + e.bytes.length, head);
    const buf = new ArrayBuffer(total);
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    dv.setUint16(0, 0, true); dv.setUint16(2, 1, true); dv.setUint16(4, entries.length, true);
    let offset = head;
    entries.forEach((e, i) => {
      const o = 6 + 16 * i;
      dv.setUint8(o, e.size >= 256 ? 0 : e.size); dv.setUint8(o + 1, e.size >= 256 ? 0 : e.size);
      dv.setUint8(o + 2, 0); dv.setUint8(o + 3, 0);
      dv.setUint16(o + 4, 1, true); dv.setUint16(o + 6, 32, true);
      dv.setUint32(o + 8, e.bytes.length, true); dv.setUint32(o + 12, offset, true);
      u8.set(e.bytes, offset);
      offset += e.bytes.length;
    });
    return u8;
  };

  const prepareFavicon = async (file) => {
    const bitmap = await openBitmap(file);
    const sizes = { "favicon-32.png": 32, "favicon-48.png": 48, "apple-touch-icon.png": 180, "icon-192.png": 192, "icon-512.png": 512 };
    const files = [];
    const raw = {};
    for (const [name, size] of Object.entries(sizes)) {
      const blob = await squarePng(bitmap, size);
      raw[size] = new Uint8Array(await blob.arrayBuffer());
      files.push({ name, base64: await toBase64(blob) });
    }
    bitmap.close();
    const ico = buildIco([{ size: 32, bytes: raw[32] }, { size: 48, bytes: raw[48] }]);
    files.push({ name: "favicon.ico", base64: await toBase64(new Blob([ico])) });
    return { files, preview: URL.createObjectURL(new Blob([raw[48]], { type: "image/png" })) };
  };

  const parseClock = (v) => {
    const p = String(v).trim().split(":").map(Number);
    if (!p.length || p.some((n) => !Number.isFinite(n) || n < 0)) return 0;
    return p.reduce((t, n) => t * 60 + n, 0);
  };
  const clock = (n) => {
    const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), r = n % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(r).padStart(2, "0");
  };

  const fail = (it, text) => { it.err.textContent = text; it.card.classList.add("bad"); };
  const clear = (it) => { it.err.textContent = ""; it.card.classList.remove("bad"); };
  const dropItem = (it) => { items = items.filter((x) => x !== it); it.card.remove(); refresh(); };
  const field = (label, node, hint) => [el("label", { class: "adm-q" }, label, hint ? el("small", {}, hint) : ""), node];

  const categories = () => [
    ...(seriesList.length ? seriesList : FALLBACK_SERIES).filter((s) => s.slug !== "video" && !removedSections.has(s.slug)).map((s) => ({ slug: s.slug, title: s.title })),
    ...newSections.map((n) => ({ slug: "new:" + n.tempId, title: n.title })),
  ];

  const repaintCards = () => items.forEach((it) => { if (it.paint) it.paint(); });

  const renderImage = (it) => {
    const tiles = el("div", { class: "adm-tiles" });
    const extra = el("div");
    const thumb = el("img", { class: "adm-thumb", alt: "Preview", hidden: "" });
    const prep = el("p", { class: "adm-note" }, "Preparing...");
    it.err = el("p", { class: "adm-err", role: "alert" });

    it.paint = () => {
      tiles.replaceChildren(...categories().map((s) => el("button", { class: "adm-tile", type: "button", "aria-pressed": String(it.series === s.slug), onclick: () => { it.series = s.slug; clear(it); it.paint(); } }, s.title)));
      extra.replaceChildren(...(it.series === "album-art" ? field("Link (optional)", el("input", { class: "adm-in", type: "url", inputmode: "url", placeholder: "https://", oninput: (e) => { it.linkUrl = e.target.value; } })) : []));
    };

    it.ready = prepareImage(it.file).then((r) => { it.image = r.base64; it.preview = r.preview; thumb.src = r.preview; thumb.hidden = false; prep.hidden = true; })
      .catch((e) => { prep.hidden = true; fail(it, e.message); });

    it.card = el("div", { class: "adm-card" },
      thumb, prep,
      ...field("Category", tiles),
      ...field("Medium", el("input", { class: "adm-in", type: "text", placeholder: "e.g. Gouache on paper", oninput: (e) => { it.medium = e.target.value; } })),
      ...field("Description", el("textarea", { class: "adm-in", placeholder: "e.g. Two figures in pointed hats among flowers and stars", oninput: (e) => { it.alt = e.target.value; clear(it); } }), "Read aloud by screen readers and used by search engines."),
      ...field("Title", el("input", { class: "adm-in", type: "text", placeholder: "Untitled", oninput: (e) => { it.title = e.target.value; } })),
      ...field("Date made", el("input", { class: "adm-in", type: "date", value: it.date, oninput: (e) => { it.date = e.target.value; } })),
      extra, it.err,
      el("p", {}, el("button", { class: "adm-btn", type: "button", onclick: () => dropItem(it) }, "Remove")));
    it.paint();
    list.append(it.card);
  };

  const renderVideo = (it) => {
    it.err = el("p", { class: "adm-err", role: "alert" });
    const thumb = el("img", { class: "adm-thumb v", alt: "", hidden: "" });
    const info = el("p", { class: "adm-note" });
    const titleIn = el("input", { class: "adm-in", type: "text", placeholder: "Title", oninput: (e) => { it.title = e.target.value; clear(it); } });
    const dateIn = el("input", { class: "adm-in", type: "date", value: it.date, oninput: (e) => { it.date = e.target.value; } });
    const lengthIn = el("input", { class: "adm-in", type: "text", inputmode: "numeric", placeholder: "7:52", oninput: (e) => { it.seconds = parseClock(e.target.value); clear(it); } });
    const lengthWrap = el("div", { hidden: "" }, ...field("Length (minutes:seconds)", lengthIn));
    let seq = 0, timer = 0;

    const lookup = async () => {
      const mine = ++seq;
      const link = it.link.trim();
      it.id = ""; it.image = ""; thumb.hidden = true; info.textContent = ""; lengthWrap.hidden = true; clear(it);
      if (!link) return;
      info.textContent = "Looking up the video...";
      try {
        const j = await apiJson("/api/video?url=" + encodeURIComponent(link));
        if (mine !== seq) return;
        if (j.unavailable) { info.textContent = ""; fail(it, "This video is private or unavailable."); return; }
        const t = await prepareThumb(await (await api("/api/thumb?id=" + encodeURIComponent(j.id))).blob());
        if (mine !== seq) return;
        it.id = j.id; it.image = t.base64; it.preview = t.preview;
        thumb.src = t.preview; thumb.hidden = false;
        if (j.title) { it.title = j.title; titleIn.value = j.title; }
        if (j.date) { it.date = j.date; dateIn.value = j.date; }
        const notes = [];
        if (j.seconds) { it.seconds = j.seconds; notes.push(clock(j.seconds)); }
        else { it.seconds = parseClock(lengthIn.value); lengthWrap.hidden = false; }
        if (!j.embeddable) notes.push("Embedding is turned off for this video, so it will not play on the site.");
        info.textContent = notes.join(" · ");
      } catch (e) { if (mine === seq) { info.textContent = ""; fail(it, e.message); } }
    };

    const linkIn = el("input", { class: "adm-in", type: "url", inputmode: "url", placeholder: "https://", oninput: (e) => { it.link = e.target.value; clearTimeout(timer); timer = setTimeout(lookup, 500); } });

    it.card = el("div", { class: "adm-card" },
      ...field("Link", linkIn), thumb, info,
      ...field("Category", el("div", { class: "adm-tiles" }, el("button", { class: "adm-tile", type: "button", "aria-pressed": "true" }, "Video"))),
      ...field("Medium", el("input", { class: "adm-in", type: "text", placeholder: "e.g. 16mm film", oninput: (e) => { it.medium = e.target.value; } })),
      ...field("Title", titleIn),
      ...field("Date made", dateIn),
      lengthWrap,
      ...field("Description (optional)", el("textarea", { class: "adm-in", oninput: (e) => { it.note = e.target.value; } })),
      it.err,
      el("p", {}, el("button", { class: "adm-btn", type: "button", onclick: () => dropItem(it) }, "Remove")));
    list.append(it.card);
    linkIn.focus();
  };

  const addVideoCard = () => {
    const it = { kind: "video", link: "", id: "", image: "", title: "", seconds: 0, date: new Date().toISOString().slice(0, 10), medium: "", note: "" };
    items.push(it);
    renderVideo(it);
    refresh();
  };

  const addFiles = (files) => {
    const skipped = [];
    for (const f of files) {
      if (!OK_EXT.test(f.name) && !OK_TYPE.test(f.type)) { skipped.push(f.name); continue; }
      const it = { kind: "image", file: f, series: "", medium: "", title: "", date: new Date(f.lastModified || Date.now()).toISOString().slice(0, 10), alt: "", note: "", linkUrl: "", image: "" };
      items.push(it);
      renderImage(it);
    }
    if (skipped.length) alert("Skipped, unsupported format:\n\n" + skipped.join("\n") + "\n\nSupported: JPG, PNG, WebP, AVIF.");
    refresh();
  };

  const closeAll = () => {
    for (const p of [panel, sitePanel]) if (p) p.hidden = true;
    if (reviewPanel) { reviewPanel.remove(); reviewPanel = null; }
    shade.hidden = true;
    document.body.style.overflow = "";
  };
  const openPanel = () => {
    if (removalCount()) { toast("Publish or undo the removals first. Adding and removing can't be published together."); return; }
    closeAll();
    repaintCards();
    panel.hidden = false; shade.hidden = false; document.body.style.overflow = "hidden";
  };

  const buildPanel = () => {
    const pick = el("input", { type: "file", accept: ".jpg,.jpeg,.png,.webp,.avif", multiple: "", hidden: "" });
    pick.addEventListener("change", () => { addFiles([...pick.files]); pick.value = ""; });
    list = el("div");
    const drop = el("div", {},
      el("div", { class: "adm-pair" },
        el("button", { class: "adm-btn", type: "button", onclick: () => pick.click() }, "Choose pictures"),
        el("button", { class: "adm-btn", type: "button", onclick: addVideoCard }, "Add a video link"),
        el("button", { class: "adm-btn", type: "button", onclick: startNewPost }, "Write a post")),
      pick);
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("adm-drop-over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("adm-drop-over"); }));
    drop.addEventListener("drop", (e) => addFiles([...e.dataTransfer.files]));

    shade = el("div", { class: "adm-shade", hidden: "", onclick: closeAll });
    panel = el("aside", { class: "adm-panel", hidden: "", "aria-label": "Add work" },
      el("div", { class: "adm-head" },
        el("div", {}, el("h2", {}, "Add work"), el("p", { class: "adm-sub" }, "Added pieces are published with the Publish button.")),
        el("button", { class: "adm-btn", type: "button", onclick: closeAll }, "Done")),
      drop, list);
    document.body.append(shade, panel);
  };

  const trackEdit = (node) => {
    const key = node.dataset.edit;
    const now = node.textContent.trim();
    if (now !== (orig[key] || "").trim()) edits[key] = now; else delete edits[key];
    refresh();
  };

  const wireEditable = (node) => {
    const key = node.dataset.edit;
    if (orig[key] === undefined) orig[key] = node.textContent;
    if (!node.dataset.label) node.dataset.label = LABELS[key] || (key.startsWith("bio.") ? "Paragraph" : "Click to edit");
    node.hidden = false;
    node.contentEditable = "plaintext-only";
    if (node.contentEditable !== "plaintext-only") node.contentEditable = "true";
    node.spellcheck = true;
    node.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); node.blur(); } });
    node.addEventListener("paste", (e) => {
      e.preventDefault();
      const t = ((e.clipboardData || window.clipboardData).getData("text") || "").replace(/\s+/g, " ");
      document.execCommand("insertText", false, t);
    });
    node.addEventListener("input", () => trackEdit(node));
    node.addEventListener("blur", () => { const t = node.textContent.replace(/\s+/g, " ").trim(); if (t !== node.textContent) node.textContent = t; trackEdit(node); });
  };

  const pickFile = (accept, onFile) => {
    const input = el("input", { type: "file", accept, hidden: "" });
    input.addEventListener("change", () => { if (input.files[0]) onFile(input.files[0]); input.remove(); });
    document.body.append(input);
    input.click();
  };

  const setHeadshot = async (file) => {
    try {
      const r = await prepareImage(file, 2000, "#fff");
      const probe = new Image();
      await new Promise((resolve) => { probe.onload = resolve; probe.onerror = resolve; probe.src = r.preview; });
      const shotBox = document.querySelector(".about .shot");
      const savedStyle = shotBox ? shotBox.getAttribute("style") : null;
      const savedPic = shotBox && shotBox.querySelector("picture, img") ? shotBox.querySelector("picture, img").cloneNode(true) : null;
      if (shotBox && probe.naturalWidth) {
        shotBox.style.setProperty("--aw", String(probe.naturalWidth));
        shotBox.style.setProperty("--ah", String(probe.naturalHeight));
        shotBox.style.setProperty("--pos", "50% 50%");
      }
      const restoreShot = assets.headshot ? assets.headshot.restore : () => {
        if (!shotBox) return;
        const cur = shotBox.querySelector("picture, img");
        if (cur && savedPic) cur.replaceWith(savedPic.cloneNode(true));
        if (savedStyle !== null) shotBox.setAttribute("style", savedStyle);
      };
      assets.headshot = { files: [{ base64: r.base64 }], preview: r.preview, restore: restoreShot };
      const shot = document.querySelector(".about .shot");
      const old = shot && shot.querySelector("img");
      if (shot && old) {
        const img = el("img", { src: r.preview, alt: old.alt, class: old.className });
        shot.querySelector("picture") ? shot.querySelector("picture").replaceChildren(img) : old.replaceWith(img);
      }
      refresh();
    } catch (e) { toast(e.message); }
  };

  const setLogo = async (file) => {
    try {
      const r = await prepareSquareLogo(file);
      const logoImg = document.querySelector(".rail .logo");
      const logoPrev = assets.logo ? assets.logo.prevSrc : (logoImg ? logoImg.src : "");
      assets.logo = { files: [{ base64: r.base64 }], preview: r.preview, prevSrc: logoPrev, restore: () => { if (logoImg) logoImg.src = logoPrev; } };
      const img = document.querySelector(".rail .logo");
      if (img) img.src = r.preview;
      refresh();
    } catch (e) { toast(e.message); }
  };

  const setFavicon = async (file) => {
    try {
      const r = await prepareFavicon(file);
      const iconLinks = [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')];
      const iconPrev = assets.favicon ? assets.favicon.prev : iconLinks.map((l) => [l, l.getAttribute("href"), l.getAttribute("sizes")]);
      assets.favicon = { files: r.files, preview: r.preview, prev: iconPrev, restore: () => iconPrev.forEach(([l, h, z]) => { l.setAttribute("href", h); if (z) l.setAttribute("sizes", z); }) };
      document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((l) => { l.removeAttribute("sizes"); l.href = r.preview; });
      refresh();
    } catch (e) { toast(e.message); }
  };

  const removePara = (p) => {
    const key = p.dataset.edit;
    const box = p.closest(".adm-para");
    if (newParas.has(key) && !(orig[key] || "")) {
      newParas.delete(key);
      delete edits[key];
      if (box) box.remove(); else p.remove();
      refresh();
      return;
    }
    p.textContent = "";
    trackEdit(p);
    if (box) box.hidden = true;
    refresh();
  };

  const wrapPara = (p) => {
    const box = el("div", { class: "adm-para" });
    p.replaceWith(box);
    box.append(p, el("button", { class: "adm-btn adm-para-x", type: "button", title: "Remove this paragraph", "aria-label": "Remove this paragraph", onclick: () => removePara(p) }, xIcon()));
  };

  const setupAbout = () => {
    const html = document.documentElement;
    const drop = () => { if (html.classList.contains("fit")) html.classList.remove("fit"); };
    new MutationObserver(drop).observe(html, { attributes: true, attributeFilter: ["class"] });
    drop();
    document.body.classList.add("adm-editing");
    document.querySelectorAll("[data-edit]").forEach(wireEditable);
    document.querySelectorAll('[data-edit^="bio."]').forEach((p) => { if (Number(p.dataset.edit.slice(4)) >= 2) wrapPara(p); });

    const bio = document.querySelector(".about .bio");
    if (bio) {
      bio.after(el("p", { class: "adm-addp" }, el("button", { class: "adm-btn", type: "button", onclick: () => {
        if (removalCount()) { toast("Publish or undo the removals first. Adding and removing can't be published together."); return; }
        const nums = [...bio.querySelectorAll('[data-edit^="bio."]')].map((n) => Number(n.dataset.edit.slice(4)));
        const key = "bio." + (Math.max(1, ...nums) + 1);
        const p = el("p", { "data-edit": key });
        bio.append(p);
        wireEditable(p);
        wrapPara(p);
        newParas.add(key);
        refresh();
        p.focus();
      } }, "+ Add paragraph")));
    }

    const shot = document.querySelector(".about .shot");
    if (shot) shot.append(el("button", { class: "adm-btn solid adm-shot-btn", type: "button", onclick: () => pickFile(".jpg,.jpeg,.png,.webp,.avif", setHeadshot) }, "Change picture"));
  };

  const loadSite = async () => {
    if (!siteLoaded) siteLoaded = await apiJson("/api/site");
    return siteLoaded;
  };

  const linkRow = (row, rows, rerender) => el("div", { class: "adm-linkrow" },
    el("input", { class: "adm-in", type: "text", placeholder: "Name", value: row.label, "aria-label": "Link name", oninput: (e) => { row.label = e.target.value; syncLinks(rows); } }),
    el("input", { class: "adm-in", type: "url", inputmode: "url", placeholder: "https://", value: row.url, "aria-label": "Link address", oninput: (e) => { row.url = e.target.value; syncLinks(rows); } }),
    el("button", { class: "adm-btn", type: "button", "aria-label": "Remove link", onclick: () => { rows.splice(rows.indexOf(row), 1); syncLinks(rows); rerender(); } }, "×"));

  const syncLinks = (rows) => {
    const clean = rows.map((r) => ({ label: r.label.trim(), url: r.url.trim() })).filter((r) => r.label || r.url);
    if (JSON.stringify(clean) === JSON.stringify(siteLoaded.socials || [])) delete siteExtra.socials; else siteExtra.socials = clean;
    refresh();
  };

  const swatches = (themes, current, onPick) => {
    const wrap = el("div", { class: "adm-swatches" });
    const picker = el("input", { class: "adm-colorinput", type: "color", value: current.color || "#6a5560", "aria-label": "Pick any color" });
    const custom = el("label", { class: "adm-swatch custom", title: "Pick any color" }, picker);
    picker.addEventListener("input", () => { current.theme = "custom"; current.color = picker.value; onPick(); paint(); });
    const paint = () => {
      const isCustom = current.theme === "custom";
      custom.setAttribute("aria-pressed", String(isCustom));
      custom.style.background = isCustom ? current.color : "";
      custom.classList.toggle("chosen", isCustom);
      wrap.replaceChildren(...Object.entries(themes).map(([key, color]) => el("button", { class: "adm-swatch", type: "button", "aria-label": key, "aria-pressed": String(current.theme === key), style: "background:" + color, onclick: () => { current.theme = key; current.color = ""; onPick(); paint(); } })), custom);
    };
    paint();
    return wrap;
  };

  const asset = (title, preview, current, onChange, hint) => el("div", { class: "adm-asset" },
    el("img", { class: "adm-asset-img", src: preview, alt: "" }),
    el("div", {}, el("b", {}, title), hint ? el("small", {}, hint) : ""),
    el("button", { class: "adm-btn", type: "button", onclick: onChange }, current ? "Changed" : "Change"));

  const DEFAULT_PAGES = { home: { label: "Most Recent", theme: "charcoal", color: "" }, about: { label: "About", theme: "ink", color: "" } };

  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const hexOf = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

  const themeVarsStr = (color) => {
    const paper = rgbOf(color);
    const light = [244, 240, 232], dark = [29, 29, 31];
    const useLight = ratio(paper, light) >= ratio(paper, dark);
    const ink = useLight ? light : dark;
    const v = { paper, ink, text: mixRgb(ink, paper, 0.08), muted: mixRgb(ink, paper, 0.35), rule: mixRgb(paper, ink, 0.18), btnBg: ink, btnFg: useLight ? mixRgb(paper, [0, 0, 0], 0.6) : mixRgb(paper, [255, 255, 255], 0.85) };
    return Object.entries(v).map(([k, c]) => "--" + k + ":" + hexOf(c)).join(";");
  };

  const applyTheme = (theme, color) => {
    const html = document.documentElement;
    if (color) { html.setAttribute("data-theme", "custom"); html.setAttribute("style", themeVarsStr(color)); return; }
    if (baseTheme && theme === baseTheme.theme) {
      html.setAttribute("data-theme", baseTheme.theme);
      if (baseTheme.style === null) html.removeAttribute("style"); else html.setAttribute("style", baseTheme.style);
      return;
    }
    html.setAttribute("data-theme", theme || "charcoal");
    html.removeAttribute("style");
  };

  const colorOf = (e) => e.color || themeMap[e.theme] || "#2d2f30";

  const sectionEntries = (site) => {
    const pages = { home: { ...DEFAULT_PAGES.home, ...((site.pages || {}).home || {}) }, about: { ...DEFAULT_PAGES.about, ...((site.pages || {}).about || {}) } };
    const page = (id, href) => ({ key: "page:" + id, kind: "page", id, href, title: pages[id].label, theme: pages[id].theme, color: pages[id].color || "" });
    return [
      page("home", "/"),
      ...(seriesList.length ? seriesList : FALLBACK_SERIES).map((x) => ({ key: x.slug, kind: "series", id: x.slug, href: "/series/" + x.slug + "/", title: x.title, theme: x.theme || "charcoal", color: x.color || "", count: x.count || 0 })),
      page("about", "/about/"),
    ];
  };

  const previewSection = (entry) => {
    const eff = { ...entry, ...(sectionEdits[entry.key] || {}) };
    const nav = navEl();
    const link = nav && [...nav.querySelectorAll("a")].find((a) => a.getAttribute("href") === entry.href);
    if (link) {
      if (link.dataset.origLabel === undefined) link.dataset.origLabel = link.textContent;
      link.textContent = sectionEdits[entry.key] && sectionEdits[entry.key].title ? eff.title : link.dataset.origLabel;
    }
    const here = entry.kind === "page" ? location.pathname === entry.href : location.pathname.startsWith(entry.href);
    if (here) applyTheme(eff.theme, eff.color);
  };

  const setSectionEdit = (entry, patch) => {
    const cur = { ...(sectionEdits[entry.key] || {}), ...patch };
    if (cur.title !== undefined && cur.title === entry.title) delete cur.title;
    if (cur.theme !== undefined && cur.theme === entry.theme && (cur.color || "") === (entry.color || "")) { delete cur.theme; delete cur.color; }
    if (Object.keys(cur).length) sectionEdits[entry.key] = cur; else delete sectionEdits[entry.key];
    previewSection(entry);
    refresh();
  };

  const seriesUpdates = () => Object.entries(sectionEdits).filter(([k]) => !k.startsWith("page:")).map(([slug, ed]) => ({ slug, ...ed }));

  const xIcon = () => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("width", "11");
    svg.setAttribute("height", "11");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M1.5 1.5l9 9m0-9l-9 9");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.7");
    path.setAttribute("stroke-linecap", "round");
    svg.append(path);
    return svg;
  };

  const buildSitePanel = async () => {
    const site = await loadSite();
    const body = el("div");
    const rows = (siteExtra.socials || site.socials || []).map((s) => ({ label: s.label || "", url: s.url || "" }));
    const linksBox = el("div");
    const renderLinks = () => linksBox.replaceChildren(...rows.map((r) => linkRow(r, rows, renderLinks)));
    renderLinks();

    const logoSrc = (document.querySelector(".rail .logo") || {}).src || "";
    const iconSrc = (document.querySelector('link[rel="icon"][sizes="32x32"]') || document.querySelector('link[rel="icon"]') || {}).href || "";
    const shotSrc = (document.querySelector(".about .shot img") || {}).src || "";
    const imgs = {};
    const assetRow = (kind, title, src, change, hint) => {
      const row = asset(title, src, !!assets[kind], change, hint);
      imgs[kind] = row;
      return row;
    };
    const redo = (kind, title, src, change, hint) => { const fresh = asset(title, assets[kind] ? assets[kind].preview : src, !!assets[kind], change, hint); imgs[kind].replaceWith(fresh); imgs[kind] = fresh; };

    const picker = (kind, accept, setter, title, src, hint) => {
      const change = () => pickFile(accept, async (f) => { await setter(f); redo(kind, title, src, change, hint); });
      return assetRow(kind, title, src, change, hint);
    };

    const alt = el("textarea", { class: "adm-in", oninput: (e) => { if (e.target.value.trim() === (site.headshotAlt || "").trim()) delete siteExtra.headshotAlt; else siteExtra.headshotAlt = e.target.value.trim(); refresh(); } });
    alt.value = siteExtra.headshotAlt !== undefined ? siteExtra.headshotAlt : (site.headshotAlt || "");
    const email = el("input", { class: "adm-in", type: "text", inputmode: "email", placeholder: "name@example.com", oninput: (e) => { if (e.target.value.trim() === (site.email || "").trim()) delete siteExtra.email; else siteExtra.email = e.target.value.trim(); refresh(); } });
    email.value = siteExtra.email !== undefined ? siteExtra.email : (site.email || "");

    const toggleSection = async (s, rerender) => {
      if (removedSections.has(s.slug)) { removedSections.delete(s.slug); rerender(); repaintCards(); refresh(); return; }
      if (additionCount()) { toast("Publish or discard the new additions first. Adding and removing can't be published together."); return; }
      const extra = s.count ? " and its " + s.count + (s.count === 1 ? " piece" : " pieces") : "";
      const ok = await confirmBox("Remove this section?", "\u201c" + s.title + "\u201d" + extra + " will be removed from the site and the side menu when you publish.", "Remove");
      if (!ok) return;
      removedSections.add(s.slug);
      rerender(); repaintCards(); refresh();
    };

    const sectionBox = el("div", { class: "adm-secs" });
    const draft = { title: "", intro: "", theme: "charcoal", color: "" };
    let openKey = "";
    const entries = sectionEntries(site);
    sectionIndex = Object.fromEntries(entries.map((e) => [e.key, e]));

    const sectionRow = (entry) => {
      const eff = () => ({ ...entry, ...(sectionEdits[entry.key] || {}) });
      const gone = entry.kind === "series" && removedSections.has(entry.id);
      const dot = el("span", { class: "adm-dot" });
      const name = el("span", { class: "adm-sec-name" });
      const meta = el("small", {});
      const paint = () => {
        const e = eff();
        dot.style.background = colorOf(e);
        name.textContent = e.title;
        const bits = [];
        if (entry.kind === "page") bits.push("Page");
        if (entry.count) bits.push(entry.count + (entry.count === 1 ? " piece" : " pieces"));
        if (sectionEdits[entry.key]) bits.push("edited");
        meta.textContent = bits.join(" \u00b7 ");
      };
      const inner = el("div", { class: "adm-drop-in" });
      const nameIn = el("input", { class: "adm-in", type: "text", value: eff().title, "aria-label": "Section name", oninput: (ev) => { setSectionEdit(entry, { title: ev.target.value.trim() || entry.title }); paint(); } });
      const cur = { theme: eff().theme, color: eff().color || "" };
      inner.append(
        ...field("Name", nameIn),
        ...field("Color", swatches(themeMap, cur, () => { setSectionEdit(entry, { theme: cur.theme, color: cur.color }); paint(); })));
      if (entry.kind === "series") {
        inner.append(el("p", {}, el("button", { class: "adm-btn" + (gone ? "" : " danger"), type: "button", onclick: () => toggleSection({ slug: entry.id, title: entry.title, count: entry.count }, renderSections) }, gone ? "Undo remove" : "Remove section")));
      }
      const row = el("div", { class: "adm-sec" + (gone ? " gone" : "") + (openKey === entry.key ? " open" : "") });
      const head = el("button", { class: "adm-sec-head", type: "button", "aria-expanded": String(openKey === entry.key), onclick: () => {
        const willOpen = !row.classList.contains("open");
        sectionBox.querySelectorAll(".adm-sec.open").forEach((r) => { r.classList.remove("open"); r.querySelector(".adm-sec-head").setAttribute("aria-expanded", "false"); });
        if (willOpen) { row.classList.add("open"); head.setAttribute("aria-expanded", "true"); openKey = entry.key; } else openKey = "";
      } }, dot, el("span", { class: "adm-sec-t" }, name, meta), el("span", { class: "adm-chev", "aria-hidden": "true" }));
      row.append(head, el("div", { class: "adm-drop" }, inner));
      paint();
      return row;
    };

    const renderSections = () => sectionBox.replaceChildren(
      ...entries.map(sectionRow),
      ...newSections.map((n) => el("p", { class: "adm-listline pending" }, n.title + " (new)", el("button", { class: "adm-btn", type: "button", onclick: () => { newSections = newSections.filter((x) => x !== n); renderSections(); repaintCards(); refresh(); } }, "Remove"))));
    renderSections();
    const nameIn = el("input", { class: "adm-in", type: "text", placeholder: "Section name", oninput: (e) => { draft.title = e.target.value; } });
    const introIn = el("input", { class: "adm-in", type: "text", placeholder: "Short description (optional)", oninput: (e) => { draft.intro = e.target.value; } });
    const addSection = () => {
      if (removalCount()) { toast("Publish or undo the removals first. Adding and removing can't be published together."); return; }
      const title = draft.title.trim();
      if (!title) { toast("Give the section a name."); return; }
      newSections.push({ tempId: String(Date.now()), title, intro: draft.intro.trim(), theme: draft.theme, color: draft.color });
      draft.title = ""; draft.intro = ""; nameIn.value = ""; introIn.value = "";
      renderSections(); repaintCards(); refresh();
    };

    body.append(
      el("h3", { class: "adm-h" }, "Pictures"),
      ...(onAbout ? [picker("headshot", ".jpg,.jpeg,.png,.webp,.avif", setHeadshot, "About picture", shotSrc)] : []),
      ...(onAbout ? field("Picture description", alt, "Read aloud by screen readers.") : []),
      picker("logo", ".jpg,.jpeg,.png,.webp,.avif", setLogo, "Logo (top left)", logoSrc),
      picker("favicon", ".jpg,.jpeg,.png,.webp,.avif", setFavicon, "Tab icon", iconSrc, "Use a square picture."),
      el("h3", { class: "adm-h" }, "Contact"),
      ...field("Email", email),
      ...field("Links", linksBox),
      el("p", {}, el("button", { class: "adm-btn", type: "button", onclick: () => { if (removalCount()) { toast("Publish or undo the removals first. Adding and removing can't be published together."); return; } rows.push({ label: "", url: "" }); renderLinks(); } }, "+ Add link")),
      el("h3", { class: "adm-h" }, "Sections"),
      sectionBox,
      el("div", { class: "adm-card" },
        ...field("New section", nameIn),
        ...field("Description", introIn),
        ...field("Color", swatches(themeMap, draft, () => {})),
        el("p", {}, el("button", { class: "adm-btn solid", type: "button", onclick: addSection }, "Add section"))));
    return body;
  };

  const openSitePanel = async () => {
    closeAll();
    if (sitePanel) sitePanel.remove();
    sitePanel = el("aside", { class: "adm-panel", "aria-label": "Site settings" },
      el("div", { class: "adm-head" },
        el("div", {}, el("h2", {}, "Site"), el("p", { class: "adm-sub" }, "Changes are published with the Publish button.")),
        el("button", { class: "adm-btn", type: "button", onclick: closeAll }, "Done")),
      el("p", { class: "adm-note" }, "Loading..."));
    document.body.append(sitePanel);
    shade.hidden = false; document.body.style.overflow = "hidden";
    try {
      if (!seriesList.length) await loadSeries();
      const body = await buildSitePanel();
      sitePanel.lastChild.replaceWith(body);
    } catch (e) { sitePanel.lastChild.textContent = e.message; }
  };

  const loadSeries = async () => {
    try {
      const j = await apiJson("/api/series");
      seriesList = j.series || [];
      themeMap = j.themes || {};
    } catch {}
  };

  const validate = () => {
    let first = null;
    for (const it of items) {
      clear(it);
      let problem = "";
      if (it.kind === "video") {
        if (!it.id) problem = "Paste a link.";
        else if (!it.title.trim()) problem = "Add a title.";
        else if (!it.seconds) problem = "Add the video length.";
      } else if (!it.series) problem = "Choose a category.";
      else if (!it.alt.trim()) problem = "Add a description.";
      else if (it.alt.trim().length < 3) problem = "Make the description a bit longer.";
      if (problem) { fail(it, problem); first = first || it; }
    }
    if (first) { openPanel(); first.card.scrollIntoView({ behavior: "smooth", block: "center" }); }
    return !first;
  };

  const sitePatch = () => {
    const patch = {};
    const bioKeys = editKeys().filter((k) => k.startsWith("bio."));
    for (const [k, v] of Object.entries(edits)) if (!k.startsWith("bio.")) patch[k] = v;
    if (bioKeys.length) {
      const nodes = [...document.querySelectorAll('[data-edit^="bio."]')];
      patch.bio = nodes.filter((n) => Number(n.dataset.edit.slice(4)) < 2 || n.textContent.trim()).sort((a, b) => Number(a.dataset.edit.slice(4)) - Number(b.dataset.edit.slice(4))).map((n) => n.textContent.trim());
    }
    Object.assign(patch, siteExtra);
    const pages = {};
    for (const [key, ed] of Object.entries(sectionEdits)) {
      if (!key.startsWith("page:")) continue;
      const out = {};
      if (ed.title) out.label = ed.title;
      if (ed.theme !== undefined) { out.theme = ed.theme; out.color = ed.color || ""; }
      pages[key.slice(5)] = out;
    }
    if (Object.keys(pages).length) patch.pages = pages;
    return Object.keys(patch).length ? patch : null;
  };

  const describe = () => {
    const parts = [];
    if (items.length) parts.push(items.length === 1 ? "1 new piece will go live" : items.length + " new pieces will go live");
    if (newPostCount()) parts.push(newPostCount() === 1 ? "1 new blog post will go live" : newPostCount() + " new blog posts will go live");
    if (removals.size) parts.push(removals.size === 1 ? "1 piece will be removed" : removals.size + " pieces will be removed");
    if (removedSections.size) parts.push(removedSections.size === 1 ? "1 section and its pieces will be removed" : removedSections.size + " sections and their pieces will be removed");
    const c = changeCount();
    if (c) parts.push(c === 1 ? "1 change to the site will go live" : c + " changes to the site will go live");
    return parts.join(" and ") + " on sadiejune.com.";
  };

  const doPublish = async () => {
    if (additionCount() && removalCount()) { toast("Adding and removing can't be published together. Publish one, then the other."); return; }
    if (edits.name !== undefined && !edits.name) { toast("The name can't be empty."); return; }
    if (items.length && !validate()) return;
    const removing = removalCount() > 0 && !items.length && !changeCount();
    busy = true; refresh();
    try {
      await Promise.all(items.map((it) => it.ready));
      const bad = items.find((it) => it.kind === "image" && !it.image);
      if (bad) { fail(bad, "This picture could not be prepared. Remove it and try again."); openPanel(); busy = false; refresh(); return; }
      const adds = items.map((it) => it.kind === "video"
        ? { kind: "video", id: it.id, title: it.title, date: it.date, medium: it.medium, note: it.note, seconds: it.seconds, image: it.image }
        : { kind: "image", series: it.series, medium: it.medium, title: it.title, date: it.date, alt: it.alt, note: it.note, linkUrl: it.linkUrl, image: it.image });
      const files = [];
      for (const [kind, a] of Object.entries(assets)) for (const f of a.files) files.push({ kind, name: f.name, base64: f.base64 });
      const payload = { adds, removes: [...removals], removeSeries: [...removedSections], updateSeries: seriesUpdates(), posts: pendingPosts.map((p) => ({ slug: p.slug, title: p.title, date: p.date, summary: p.summary, body: p.body, images: p.images, cover: p.cover === undefined ? undefined : (p.cover === null ? null : { base64: p.cover.base64 }) })), removePosts: [...postRemovals], site: sitePatch(), assets: files, newSeries: newSections.map((n) => ({ tempId: n.tempId, title: n.title, intro: n.intro, theme: n.theme, color: n.color })) };
      const gone = [...removals];
      const result = await (await api("/api/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })).json();
      const nav = navEl();
      if (nav) {
        const about = aboutLink();
        (result.sections || []).forEach((slug, i) => {
          const made = newSections[i];
          if (made && about) about.before(el("a", { href: "/series/" + slug + "/" }, made.title));
        });
        (result.removedSections || []).forEach((slug) => { const a = nav.querySelector('a[href="/series/' + slug + '/"]'); if (a) a.remove(); });
      }
      for (const key of Object.keys(edits)) {
        const node = document.querySelector('[data-edit="' + key + '"]');
        if (node) orig[key] = node.textContent;
      }
      items = []; list.replaceChildren(); removals = new Set(); removalTitles = {}; saveRemovals();
      edits = {}; siteExtra = {}; assets = {}; newSections = []; removedSections = new Set(); siteLoaded = null;
      sectionEdits = {};
      pendingPosts = []; postRemovals = new Set(); postTitles = {}; savePostRemovals();
      document.querySelectorAll(".post-item.adm-gone").forEach((li) => li.remove());
      baseTheme = { theme: document.documentElement.getAttribute("data-theme"), style: document.documentElement.getAttribute("style") };
      document.querySelectorAll(".rail nav a[data-orig-label]").forEach((a) => { a.dataset.origLabel = a.textContent; });
      newParas = new Set();
      document.querySelectorAll(".adm-para").forEach((w) => { const p = w.querySelector("[data-edit]"); if (p && !p.textContent.trim()) w.remove(); });
      closeAll();
      loadSeries();
      document.querySelectorAll(".tile.adm-gone").forEach((t) => t.remove());
      toast("Published. Changes appear on the site in a couple of minutes.");
      if (gone.includes(slugOf(location.pathname))) location.href = "/";
    } catch (e) {
      if (e.status === 401) location.href = "/";
      else toast("Could not publish: " + e.message);
    }
    busy = false; refresh();
  };

  const problemOf = (it) => {
    if (it.kind === "video") {
      if (!it.id) return "Paste a link.";
      if (!it.title.trim()) return "Add a title.";
      if (!it.seconds) return "Add the video length.";
      return "";
    }
    if (!it.series) return "Choose a category.";
    if (!it.alt.trim()) return "Add a description.";
    if (it.alt.trim().length < 3) return "Make the description a bit longer.";
    return "";
  };

  const catTitle = (slug) => { const c = categories().find((x) => x.slug === slug); return c ? c.title : ""; };

  const editLabel = (key) => {
    if (!key.startsWith("bio.")) return LABELS[key] || key;
    const n = Number(key.slice(4));
    return n === 0 ? "Artist statement" : n === 1 ? "Short bio" : "Paragraph " + (n - 1);
  };

  const short = (t) => { const v = String(t || ""); return v.length > 70 ? v.slice(0, 70) + "..." : v; };

  const undoEdit = (key) => {
    const node = document.querySelector('[data-edit="' + key + '"]');
    const box = node && node.closest(".adm-para");
    if (node) {
      const idx = key.startsWith("bio.") ? Number(key.slice(4)) : -1;
      if (idx >= 2 && !(orig[key] || "")) { if (box) box.remove(); else node.remove(); }
      else { node.textContent = orig[key] || ""; if (box) box.hidden = false; }
    }
    delete edits[key];
    newParas.delete(key);
  };

  const rvRow = (thumb, title, meta, buttons, cls) => el("div", { class: "adm-rv" + (cls ? " " + cls : "") },
    thumb ? el("img", { class: "adm-rv-img", src: thumb, alt: "" }) : el("span", { class: "adm-rv-dot" }),
    el("div", { class: "adm-rv-t" }, el("b", {}, title), meta ? el("small", {}, meta) : ""),
    ...buttons);

  const rvBtn = (label, fn, cls) => el("button", { class: "adm-btn" + (cls ? " " + cls : ""), type: "button", onclick: fn }, label);

  const renderReview = () => {
    if (!reviewPanel) return;
    const body = reviewPanel.querySelector(".adm-rv-body");
    const group = (title, rows) => { if (rows.length) body.append(el("h3", { class: "adm-h" }, title), ...rows); };
    body.replaceChildren();

    group("Blog posts", pendingPosts.map((p) => rvRow(p.coverPreview || null, p.title || "Untitled post", p.isNew ? "New post" : "Edited post", [
      rvBtn("Edit", () => openBlogEditor(p)),
      rvBtn("Discard", () => { pendingPosts = pendingPosts.filter((x) => x !== p); refresh(); }),
    ])));

    group("New pieces", items.map((it) => {
      const problem = problemOf(it);
      const name = it.title && it.title.trim() ? it.title.trim() : (it.kind === "video" ? "Video" : "Untitled");
      const meta = [it.kind === "video" ? "Video" : catTitle(it.series), problem].filter(Boolean).join(" \u00b7 ");
      return rvRow(it.preview, name, meta, [
        rvBtn("Edit", () => { openPanel(); it.card.scrollIntoView({ block: "center" }); }),
        rvBtn("Discard", () => { dropItem(it); }),
      ], problem ? "warn" : "");
    }));

    group("Being removed", [
      ...[...postRemovals].map((slug) => rvRow(null, postTitles[slug] || slug, "Blog post", [rvBtn("Undo", () => { postRemovals.delete(slug); savePostRemovals(); refresh(); })], "gone")),
      ...[...removals].map((slug) => rvRow(null, removalTitles[slug] || slug, "Piece", [rvBtn("Undo", () => { removals.delete(slug); saveRemovals(); refresh(); })], "gone")),
      ...[...removedSections].map((slug) => {
        const sec = seriesList.find((x) => x.slug === slug) || { title: slug };
        return rvRow(null, sec.title, "Section" + (sec.count ? " \u00b7 " + sec.count + (sec.count === 1 ? " piece goes too" : " pieces go too") : ""), [rvBtn("Undo", () => { removedSections.delete(slug); repaintCards(); refresh(); })], "gone");
      }),
    ]);

    group("Site changes", [
      ...editKeys().map((key) => rvRow(null, editLabel(key), edits[key] === undefined ? "New paragraph" : (short(edits[key]) || "Cleared"), [rvBtn("Undo", () => { undoEdit(key); refresh(); })])),
      ...Object.keys(siteExtra).map((key) => rvRow(null, { email: "Email", socials: "Links", headshotAlt: "Picture description" }[key] || key, key === "email" ? short(siteExtra.email) : "", [rvBtn("Undo", () => { delete siteExtra[key]; refresh(); })])),
      ...Object.keys(assets).map((kind) => rvRow(assets[kind].preview, { headshot: "New About picture", logo: "New logo", favicon: "New tab icon" }[kind] || kind, "", [rvBtn("Undo", () => { if (assets[kind].restore) assets[kind].restore(); delete assets[kind]; refresh(); })])),
      ...Object.keys(sectionEdits).map((key) => {
        const entry = sectionIndex[key] || { title: key };
        const ed = sectionEdits[key];
        const bits = [];
        if (ed.title) bits.push("renamed to " + ed.title);
        if (ed.theme !== undefined || ed.color !== undefined) bits.push("new color");
        return rvRow(null, entry.title, bits.join(" \u00b7 "), [rvBtn("Undo", () => { delete sectionEdits[key]; if (sectionIndex[key]) previewSection(sectionIndex[key]); refresh(); })]);
      }),
      ...newSections.map((n) => rvRow(null, n.title, "New section", [rvBtn("Undo", () => { newSections = newSections.filter((x) => x !== n); repaintCards(); refresh(); })])),
    ]);

    const nothing = !items.length && !removalCount() && !changeCount() && !pendingPosts.length;
    if (nothing) body.append(el("p", { class: "adm-note" }, "Nothing to publish yet."));
    const removingOnly = removalCount() > 0 && !items.length && !changeCount();
    const go = reviewPanel.querySelector(".adm-rv-go");
    go.textContent = busy ? "Publishing..." : (removingOnly ? "Remove and publish" : "Publish");
    go.classList.toggle("danger", removingOnly);
    go.disabled = busy || nothing;
    reviewPanel.querySelector(".adm-rv-sum").textContent = nothing ? "" : describe() + (removingOnly ? " This takes it off the live site." : "");
  };

  const openReview = () => {
    closeAll();
    reviewPanel = el("aside", { class: "adm-panel", "aria-label": "Review changes" },
      el("div", { class: "adm-head" },
        el("div", {}, el("h2", {}, "Review"), el("p", { class: "adm-sub" }, "This is everything that goes live when you publish.")),
        el("button", { class: "adm-btn", type: "button", onclick: closeAll }, "Keep editing")),
      el("div", { class: "adm-rv-body" }),
      el("div", { class: "adm-rv-foot" },
        el("p", { class: "adm-rv-sum" }),
        el("button", { class: "adm-btn solid adm-rv-go", type: "button", onclick: () => doPublish() }, "Publish")));
    document.body.append(reviewPanel);
    shade.hidden = false;
    document.body.style.overflow = "hidden";
    renderReview();
  };

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  const placeBar = () => {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(POS_KEY) || "null"); } catch {}
    if (!saved) return;
    const r = bar.getBoundingClientRect();
    bar.style.left = clamp(saved.x * innerWidth, 8, Math.max(8, innerWidth - r.width - 8)) + "px";
    bar.style.top = clamp(saved.y * innerHeight, 8, Math.max(8, innerHeight - r.height - 8)) + "px";
    bar.style.bottom = "auto";
    bar.style.transform = "none";
  };

  const makeDraggable = (grip) => {
    let dx = 0, dy = 0, moving = false;
    grip.addEventListener("pointerdown", (e) => {
      const r = bar.getBoundingClientRect();
      dx = e.clientX - r.left; dy = e.clientY - r.top; moving = true;
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    grip.addEventListener("pointermove", (e) => {
      if (!moving) return;
      const r = bar.getBoundingClientRect();
      bar.style.left = clamp(e.clientX - dx, 8, Math.max(8, innerWidth - r.width - 8)) + "px";
      bar.style.top = clamp(e.clientY - dy, 8, Math.max(8, innerHeight - r.height - 8)) + "px";
      bar.style.bottom = "auto"; bar.style.transform = "none";
    });
    const end = () => {
      if (!moving) return;
      moving = false;
      const r = bar.getBoundingClientRect();
      localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left / innerWidth, y: r.top / innerHeight }));
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("dblclick", () => {
      localStorage.removeItem(POS_KEY);
      bar.style.left = ""; bar.style.top = ""; bar.style.bottom = ""; bar.style.transform = "";
    });
    addEventListener("resize", placeBar);
  };

  let animTimer = 0;

  const setMinimized = (on) => {
    bar.classList.toggle("adm-min", on);
    bar.classList.add("adm-anim");
    clearTimeout(animTimer);
    animTimer = setTimeout(() => bar.classList.remove("adm-anim"), 500);
    const body = bar.querySelector(".adm-body");
    if (body) body.inert = on;
    const mini = bar.querySelector(".adm-mini");
    if (mini) { mini.textContent = on ? "+" : "\u2212"; mini.setAttribute("aria-expanded", String(!on)); }
    localStorage.setItem(MIN_KEY, on ? "1" : "0");
    setTimeout(placeBar, 420);
  };

  const allowSelection = () => {
    for (const type of ["copy", "cut", "selectstart"]) {
      addEventListener(type, (e) => {
        const node = e.target && (e.target.nodeType === 1 ? e.target : e.target.parentElement);
        if (node && node.closest && node.closest("[contenteditable], input, textarea, .adm-panel")) e.stopPropagation();
      }, true);
    }
  };

  const startAdmin = () => {
    if (bar) return;
    allowSelection();
    baseTheme = { theme: document.documentElement.getAttribute("data-theme"), style: document.documentElement.getAttribute("style") };
    buildPanel();
    countEl = el("button", { class: "adm-count", type: "button", hidden: "", title: "Review your changes", onclick: () => openReview() });
    publishBtn = el("button", { class: "adm-btn solid", type: "button", hidden: "", onclick: () => openReview() }, "Publish");
    addBtn = el("button", { class: "adm-btn", type: "button", onclick: () => openPanel() }, "+ Add");
    const grip = el("span", { class: "adm-grip", title: "Drag to move. Double-click to reset.", "aria-label": "Move the admin bar" }, "⋮⋮ Admin");
    const mini = el("button", { class: "adm-btn adm-mini", type: "button", "aria-label": "Show or hide the admin bar", onclick: () => setMinimized(!bar.classList.contains("adm-min")) }, "−");
    const body = el("div", { class: "adm-body" }, el("div", { class: "adm-inner" },
      addBtn,
      el("button", { class: "adm-btn", type: "button", onclick: openSitePanel }, "Site"),
      countEl, publishBtn,
      el("button", { class: "adm-btn", type: "button", onclick: async () => {
        await fetch("/api/logout", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "admin" } });
        sessionStorage.removeItem(RM_KEY);
        location.reload();
      } }, "Sign out")));
    bar = el("div", { class: "adm-bar", role: "toolbar", "aria-label": "Admin" }, grip, body, mini);
    document.body.append(bar);
    makeDraggable(grip);
    if (localStorage.getItem(MIN_KEY) === "1") {
      bar.classList.add("adm-min");
      body.inert = true;
      mini.textContent = "+";
      mini.setAttribute("aria-expanded", "false");
    } else mini.setAttribute("aria-expanded", "true");
    placeBar();
    decorate();
    decorateBlog();
    if (onAbout) setupAbout();
    loadSeries();
    refresh();
    addEventListener("beforeunload", (e) => { if (additionCount() || changeCount()) { e.preventDefault(); e.returnValue = ""; } });
  };

  const init = async () => {
    try {
      const res = await fetch("/api/session", { credentials: "same-origin", headers: { "X-Requested-With": "admin" } });
      if (res.ok) startAdmin(); else location.href = "/";
    } catch {}
  };

  init();
})();
