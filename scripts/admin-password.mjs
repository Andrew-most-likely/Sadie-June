import { spawnSync } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = path.join(root, "worker", "wrangler.jsonc");
const shell = process.platform === "win32";

const ask = (question) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (s.includes(question) || s === "\r\n" || s === "\n") process.stdout.write(s); };
  rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); });
});

const password = await ask("New second password: ");
if (password.length < 8) { console.log("Use at least 8 characters."); process.exit(1); }
const again = await ask("Type it again: ");
if (again !== password) { console.log("They did not match. Nothing was changed."); process.exit(1); }

const put = spawnSync("npx", ["wrangler", "secret", "bulk", "-c", config], { cwd: root, encoding: "utf8", shell, input: JSON.stringify({ ADMIN_PASSWORD_2: password }) });
process.stdout.write(put.stdout);
if (put.status !== 0) { process.stderr.write(put.stderr); process.exit(1); }
console.log("\nSaved. Either password now works, together with the 6-digit code.");
