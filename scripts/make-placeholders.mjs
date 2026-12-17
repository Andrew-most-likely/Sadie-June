

import fs from "node:fs";
import sharp from "sharp";

const out = "src/images/placeholder";
fs.mkdirSync(out, { recursive: true });

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const palettes = [
  ["#e9dfcf", "#c8553d", "#2f4858", "#f2b134"],
  ["#dfe6e0", "#3d5a4c", "#d9a441", "#8c3b2f"],
  ["#efe4d6", "#355c7d", "#c06c84", "#f8b195"],
  ["#e6e1d6", "#222222", "#b8452c", "#d9c9a3"],
  ["#dce3e8", "#46494c", "#c4a35a", "#7b9e89"],
  ["#f0e6dd", "#6b4226", "#e2a03f", "#3b6064"],
];

const ratios = {
  video: [[16, 9], [16, 9], [4, 3], [16, 9], [21, 9], [16, 9]],
  "album-art": [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]],
  watercolors: [[3, 4], [4, 5], [2, 3], [4, 3], [5, 7], [3, 4]],
};

function svg(series, w, h, pal, label) {
  const [bg, a, b, c] = pal;
  let shapes = "";
  if (series === "watercolors") {
    shapes += `<defs><filter id="b"><feGaussianBlur stdDeviation="${w / 28}"/></filter></defs><g filter="url(#b)" opacity=".8">`;
    for (let i = 0; i < 5; i++) {
      shapes += `<ellipse cx="${rnd() * w}" cy="${rnd() * h}" rx="${w * (0.12 + rnd() * 0.25)}" ry="${h * (0.1 + rnd() * 0.25)}" fill="${pick([a, b, c])}"/>`;
    }
    shapes += `</g>`;
  } else if (series === "album-art") {
    shapes += `<circle cx="${w * 0.5}" cy="${h * 0.5}" r="${w * (0.22 + rnd() * 0.15)}" fill="${a}"/>`;
    shapes += `<rect x="${w * 0.1}" y="${h * (0.65 + rnd() * 0.2)}" width="${w * 0.8}" height="${h * 0.05}" fill="${b}"/>`;
    shapes += `<circle cx="${w * (0.2 + rnd() * 0.6)}" cy="${h * 0.2}" r="${w * 0.05}" fill="${c}"/>`;
  } else {
    shapes += `<rect x="0" y="${h * 0.6}" width="${w}" height="${h * 0.4}" fill="${b}"/>`;
    shapes += `<circle cx="${w * (0.25 + rnd() * 0.5)}" cy="${h * 0.38}" r="${h * 0.16}" fill="${a}"/>`;
    shapes += `<polygon points="${w * 0.47},${h * 0.43} ${w * 0.47},${h * 0.57} ${w * 0.58},${h * 0.5}" fill="${bg}" opacity=".9"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${shapes}<text x="${w * 0.04}" y="${h * 0.96}" font-family="sans-serif" font-size="${Math.max(14, w / 45)}" fill="#161412" opacity=".6">${label}</text></svg>`;
}

const meta = {
  video: { medium: "Video, TODO software", size: "TODO length, 1080p", tags: ["motion", "placeholder"], status: "nfs", name: "Video" },
  "album-art": { medium: "Digital, TODO software", size: "3000 x 3000 px", tags: ["cover", "placeholder"], status: "nfs", name: "Album cover" },
  watercolors: { medium: "Watercolor on paper", size: "TODO in", tags: ["paper", "placeholder"], status: "available", name: "Watercolor" },
};

const dates = {
  video: ["2026-11-02", "2026-06-18", "2025-12-09", "2025-08-21", "2025-04-03", "2024-12-14"],
  "album-art": ["2026-09-27", "2026-04-11", "2025-10-30", "2025-07-05", "2025-02-16", "2024-11-08"],
  watercolors: ["2026-10-05", "2026-02-23", "2025-11-12", "2025-06-01", "2025-01-19", "2024-10-26"],
};

const works = [];
for (const series of Object.keys(ratios)) {
  for (let i = 0; i < 6; i++) {
    const [rw, rh] = ratios[series][i];
    const long = 1600;
    const w = rw >= rh ? long : Math.round((long * rw) / rh);
    const h = rw >= rh ? Math.round((long * rh) / rw) : long;
    const slug = `placeholder-${series}-${i + 1}`;
    const file = `placeholder/${slug}.jpg`;
    await sharp(Buffer.from(svg(series, w, h, pick(palettes), `Placeholder ${rw}:${rh}`)))
      .jpeg({ quality: 78, mozjpeg: true })
      .toFile(`src/images/${file}`);
    const m = meta[series];
    works.push({
      slug,
      title: `${m.name} placeholder ${i + 1}`,
      series,
      date: dates[series][i],
      medium: m.medium,
      size: m.size,
      image: file,
      ratio: `${rw}/${rh}`,
      alt: `Placeholder image, flat color shapes, ${rw}:${rh} frame. Replace with a literal description of the real piece.`,
      note: "TODO: one human line about this piece.",
      tags: m.tags,
      status: m.status,
      buyUrl: "",
      featured: i < 2,
    });
  }
}
fs.writeFileSync("src/_data/works.json", JSON.stringify(works, null, 2) + "\n");
console.log(`Made ${works.length} placeholder works.`);
