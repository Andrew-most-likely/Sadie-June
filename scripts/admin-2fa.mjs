import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = path.join(root, "worker", "wrangler.jsonc");
const shell = process.platform === "win32";
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const base32 = (bytes) => {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
};

const secret = base32(crypto.randomBytes(20));
const uri = `otpauth://totp/${encodeURIComponent("Sadie June admin")}?secret=${secret}&issuer=${encodeURIComponent("Sadie June")}&period=30&digits=6`;

const put = spawnSync("npx", ["wrangler", "secret", "bulk", "-c", config], { cwd: root, encoding: "utf8", shell, input: JSON.stringify({ TOTP_SECRET: secret }) });
process.stdout.write(put.stdout);
if (put.status !== 0) {
  process.stderr.write(put.stderr);
  console.log("\nCould not save the code secret. Run npm run admin:setup first, then try again.");
  process.exit(1);
}

const png = path.join(os.tmpdir(), "sadiejune-2fa-qr.png");
const made = spawnSync("npx", ["--yes", "qrcode", "-o", png, uri], { cwd: root, encoding: "utf8", shell });
if (made.status === 0 && fs.existsSync(png)) {
  spawnSync(process.platform === "win32" ? "explorer.exe" : "open", [png], { stdio: "ignore" });
  console.log("\nA QR code image just opened.");
  console.log("In Google Authenticator tap + then Scan a QR code, and scan it from the screen.");
} else {
  const qr = spawnSync("npx", ["--yes", "qrcode-terminal", uri], { cwd: root, encoding: "utf8", shell });
  process.stdout.write("\nScan this with Google Authenticator:\n\n" + (qr.status === 0 ? qr.stdout : "(QR code could not be drawn)\n"));
}

console.log("\nIf scanning does not work, choose Enter a setup key and type:");
console.log("\n  " + secret.match(/.{1,4}/g).join(" ") + "\n");
console.log("Keep the setup key somewhere safe. It is the only way to restore the code if the phone is lost.");
console.log("From now on, sign in needs the password and the 6-digit code from the app.");

await new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question("\nPress Enter once the app shows the code. ", () => { rl.close(); resolve(); });
});
fs.rmSync(png, { force: true });
