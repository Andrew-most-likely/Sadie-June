

import fs from "node:fs";
import sharp from "sharp";

const out = "src/assets/icons";
fs.mkdirSync(out, { recursive: true });

const trimmed = await sharp("src/assets/logo.jpg").extract({ left: 3, top: 3, width: 144, height: 144 }).toBuffer();
const png = (size) => sharp(trimmed).resize(size, size, { kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer();

const sizes = { "favicon-32.png": 32, "favicon-48.png": 48, "apple-touch-icon.png": 180, "icon-192.png": 192, "icon-512.png": 512 };
const bufs = {};
for (const [name, size] of Object.entries(sizes)) {
  bufs[size] = await png(size);
  fs.writeFileSync(`${out}/${name}`, bufs[size]);
}

const ico = (images) => {
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length; const entries = []; const blobs = [];
  for (const { size, data } of images) {
    const e = Buffer.alloc(16); e.writeUInt8(size, 0); e.writeUInt8(size, 1); e.writeUInt8(0, 2); e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(data.length, 8); e.writeUInt32LE(offset, 12);
    entries.push(e); blobs.push(data); offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...blobs]);
};
fs.writeFileSync(`${out}/favicon.ico`, ico([{ size: 32, data: bufs[32] }, { size: 48, data: bufs[48] }]));

await sharp("src/images/headshot.jpg")
  .extract({ left: 150, top: 330, width: 872, height: 458 })
  .resize(1200, 630, { kernel: "lanczos3" })
  .jpeg({ quality: 88, mozjpeg: true })
  .toFile("src/assets/share.jpg");

fs.writeFileSync("src/assets/site.webmanifest", JSON.stringify({
  name: "Sadie June Butterworth",
  short_name: "Sadie June",
  start_url: "/",
  display: "browser",
  background_color: "#212324",
  theme_color: "#212324",
  icons: [
    { src: "/assets/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/assets/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  ],
}, null, 2) + "\n");

console.log("icons:", fs.readdirSync(out).join(", "));
const s = await sharp("src/assets/share.jpg").metadata();
console.log(`share card ${s.width}x${s.height}, ${(fs.statSync("src/assets/share.jpg").size / 1024).toFixed(0)} KB`);
