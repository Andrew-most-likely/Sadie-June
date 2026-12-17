

["copy", "cut", "selectstart"].forEach((type) => document.addEventListener(type, (e) => e.preventDefault()));

(() => {
  const svg = document.querySelector(".soon-string");
  const path = svg && svg.querySelector("path");
  if (!path) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const W = 600, MID = 20, POINTS = 96, MODES = 8;
  const FLAT = `M0 ${MID}H${W}`;
  const x = new Array(MODES).fill(0);
  const v = new Array(MODES).fill(0);
  const w = x.map((_, i) => 2 * Math.PI * 3.1 * (i + 1));
  const g = x.map((_, i) => 1.5 + 0.9 * (i + 1));
  let raf = 0, last = 0, held = false, timer = 0;

  const draw = () => {
    let d = `M0 ${MID}`;
    for (let i = 1; i <= POINTS; i++) {
      const u = i / POINTS;
      let y = 0;
      for (let n = 0; n < MODES; n++) y += x[n] * Math.sin((n + 1) * Math.PI * u);
      d += `L${(u * W).toFixed(1)} ${(MID + y).toFixed(2)}`;
    }
    path.setAttribute("d", d);
  };
  const energy = () => x.reduce((s, xi, n) => s + Math.abs(xi) + Math.abs(v[n]) / w[n], 0);

  const step = (dt) => {
    const h = 1 / 240;
    for (let t = 0; t < dt; t += h) {
      for (let n = 0; n < MODES; n++) {
        v[n] += (-w[n] * w[n] * x[n] - 2 * g[n] * v[n]) * h;
        x[n] += v[n] * h;
      }
    }
  };
  const frame = (now) => {
    raf = 0;
    if (held) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    step(dt);
    if (energy() < 0.02) { x.fill(0); v.fill(0); path.setAttribute("d", FLAT); return; }
    draw();
    raf = requestAnimationFrame(frame);
  };
  const run = () => { if (!raf && !held) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  const pluck = (p, amp) => {
    p = Math.min(0.96, Math.max(0.04, p));
    for (let n = 0; n < MODES; n++) {
      const k = n + 1;
      x[n] += amp * (2 / (k * k * Math.PI * Math.PI)) * Math.sin(k * Math.PI * p) / (p * (1 - p));
    }
    run();
  };

  svg._strum = { pluck, hold: (on) => { held = on; if (on && raf) { cancelAnimationFrame(raf); raf = 0; } clearTimeout(timer); }, advance: (s) => { step(s); draw(); } };
  if (calm) return;

  const at = (e) => { const r = svg.getBoundingClientRect(); return { u: (e.clientX - r.left) / r.width, y: ((e.clientY - r.top) / r.height) * 40 - MID }; };
  let prevY = null;
  svg.addEventListener("pointermove", (e) => {
    const { u, y } = at(e);

    if (prevY !== null && (prevY < 0) !== (y < 0)) pluck(u, Math.min(16, 4 + Math.abs(y - prevY) * 0.9));
    prevY = y;
  });
  svg.addEventListener("pointerleave", () => { prevY = null; });
  svg.addEventListener("pointerdown", (e) => pluck(at(e).u, 14));

  const auto = () => {
    if (!held && document.visibilityState === "visible" && energy() < 0.02) pluck(0.3 + Math.random() * 0.4, 11);
    timer = setTimeout(auto, 6500);
  };
  timer = setTimeout(auto, 1100);
})();

(() => {

  const seqEl = document.getElementById("seq");
  if (seqEl && new URLSearchParams(location.search).get("from") === "all") {
    const seq = JSON.parse(seqEl.textContent).all, Q = "?from=all";
    const point = (a, n, label) => { if (n) { a.href = n.url + Q; a.setAttribute("aria-label", label + n.title); a.hidden = false; } else a.hidden = true; };
    document.querySelectorAll(".edge-prev").forEach((a) => point(a, seq.prev, "Previous: "));
    document.querySelectorAll(".edge-next").forEach((a) => point(a, seq.next, "Next: "));
    const pager = document.querySelector(".pager");
    if (pager) {
      pager.textContent = "";
      pager.setAttribute("aria-label", "More art, newest first");
      const link = (n, rel, text, label) => {
        if (!n) { const s = document.createElement("span"); s.className = "off"; s.setAttribute("aria-hidden", "true"); s.textContent = text; return s; }
        const a = document.createElement("a"); a.href = n.url + Q; a.rel = rel; a.setAttribute("aria-label", label + n.title); a.textContent = text; return a;
      };
      const count = document.createElement("span"); count.className = "count"; count.textContent = seq.index + " / " + seq.total;
      pager.append(link(seq.prev, "prev", "‹ Prev", "Previous: "), count, link(seq.next, "next", "Next ›", "Next: "));
    }
    const back = document.querySelector("a.back");
    if (back && back.dataset.allHref) { back.href = back.dataset.allHref; back.textContent = "← Back to Most Recent"; }
  }
  const prev = document.querySelector('a[rel="prev"]:not([hidden])'), next = document.querySelector('a[rel="next"]:not([hidden])');
  if (!prev && !next) return;
  for (const a of [prev, next]) if (a) { const l = document.createElement("link"); l.rel = "prefetch"; l.href = a.href; document.head.appendChild(l); }
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key === "ArrowLeft" && prev) location.href = prev.href;
    else if (e.key === "ArrowRight" && next) location.href = next.href;
  });
  const big = document.querySelector(".big");
  document.documentElement.classList.add("js");

  if (big && big.querySelector(".edge")) {
    let timer;
    const sleep = () => { clearTimeout(timer); big.classList.remove("show"); };
    const wake = () => {
      big.classList.add("show");
      clearTimeout(timer);
      timer = setTimeout(function fade() {
        if (big.querySelector(".edge:hover, .edge:focus-visible")) { timer = setTimeout(fade, 600); return; }
        big.classList.remove("show");
      }, 1200);
    };
    big.addEventListener("pointermove", wake);
    big.addEventListener("pointerdown", wake);
    big.addEventListener("pointerleave", sleep);
    big.addEventListener("touchstart", wake, { passive: true });
    addEventListener("keydown", (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") wake(); });
    addEventListener("pagehide", sleep);
  }
  let x0 = null, y0 = null;
  if (big) {
    big.addEventListener("touchstart", (e) => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } else x0 = null; }, { passive: true });
    big.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { const t = dx < 0 ? next : prev; if (t) location.href = t.href; }
    }, { passive: true });
  }
})();

document.querySelectorAll(".player[data-yt]").forEach((a) => {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    const f = document.createElement("iframe");
    f.src = "https://www.youtube-nocookie.com/embed/" + a.dataset.yt + "?autoplay=1&rel=0&playsinline=1";
    f.title = a.dataset.title || "Video";
    f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    f.className = "player-frame";
    a.replaceWith(f);
  });
});

(() => {
  const html = document.documentElement;
  const text = document.querySelector("html.fit .text");
  if (!text) return;
  const run = () => {
    html.classList.add("fit");
    if (text.scrollHeight > text.clientHeight + 1) html.classList.remove("fit");
  };
  run();
  addEventListener("resize", run);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
})();

(() => {
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!fine || calm) return;
  document.querySelectorAll(".tile a").forEach((a) => {
    const frame = a.querySelector(".frame");
    const img = frame && frame.querySelector("img");
    if (!img) return;
    a.addEventListener("pointermove", (e) => {
      const r = frame.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      const y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      img.style.transform = `translate(${(-x * 3).toFixed(2)}%, ${(-y * 3).toFixed(2)}%) scale(1.08)`;
    });
    a.addEventListener("pointerleave", () => { img.style.transform = ""; });
  });
})();

const openGate = (adminUrl) => {
  if (document.querySelector(".gate")) return;
  const base = location.hostname === "localhost" ? "http://localhost:8787" : adminUrl;
  const opener = document.activeElement;
  const input = document.createElement("input");
  input.type = "password"; input.placeholder = "Password"; input.autocomplete = "current-password"; input.required = true; input.setAttribute("aria-label", "Password");
  const code = document.createElement("input");
  code.type = "text"; code.inputMode = "numeric"; code.autocomplete = "one-time-code"; code.maxLength = 7; code.placeholder = "6-digit code"; code.setAttribute("aria-label", "6-digit code");
  const error = document.createElement("p");
  error.className = "gate-error"; error.setAttribute("role", "alert");
  const go = document.createElement("button");
  go.type = "submit"; go.className = "btn"; go.textContent = "Enter";
  const cancel = document.createElement("button");
  cancel.type = "button"; cancel.className = "gate-cancel"; cancel.textContent = "Cancel";
  const form = document.createElement("form");
  form.className = "gate-box";
  form.append(input, code, error, go, cancel);
  const wrap = document.createElement("div");
  wrap.className = "gate";
  wrap.append(form);
  const close = () => { wrap.remove(); document.removeEventListener("keydown", onKey); if (opener && opener.focus) opener.focus(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  cancel.addEventListener("click", close);
  wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    go.disabled = true; error.textContent = "";
    try {
      const res = await fetch(base + "/api/login", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: input.value, code: code.value }) });
      if (res.ok) { location.href = base + "/"; return; }
      const j = await res.json().catch(() => ({}));
      error.textContent = j.error || "That did not work.";
    } catch { error.textContent = "Could not reach the admin site."; }
    input.value = ""; code.value = "";
    go.disabled = false;
    input.focus();
  });
  document.body.append(wrap);
  input.focus();
};

(() => {
  const chip = document.querySelector(".logo-chip");
  const link = chip && chip.closest("a");
  if (!link || !link.dataset.admin) return;
  const NEED = 5, GAP = 450, SPAN = 2600;
  let times = [], timer = 0;
  chip.addEventListener("click", (e) => {
    if (!e.isTrusted || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const now = Date.now();
    if (times.length && (now - times[times.length - 1] > GAP || now - times[0] > SPAN)) times = [];
    times.push(now);
    clearTimeout(timer);
    if (times.length >= NEED) { times = []; openGate(link.dataset.admin); return; }
    timer = setTimeout(() => { times = []; location.href = link.href; }, GAP);
  });
})();

(() => {
  const imgs = [...document.querySelectorAll(".frame img, .big img, .post-thumb img, .post-cover img")];
  if (!imgs.length) return;
  const MIN = 350, STEP = 140, CAP = 1800;
  let next = performance.now() + MIN;
  const show = (img) => {
    const now = performance.now();
    const slot = Math.max(now, next);
    next = slot + STEP;
    setTimeout(() => img.classList.add("in"), Math.min(slot - now, CAP));
  };
  for (const img of imgs) {
    const go = () => { if (img.decode) img.decode().catch(() => {}).then(() => show(img)); else show(img); };
    if (img.complete && img.naturalWidth) go();
    else {
      img.addEventListener("load", go, { once: true });
      img.addEventListener("error", () => show(img), { once: true });
    }
  }
  setTimeout(() => imgs.forEach((img) => img.classList.add("in")), 8000);
})();
