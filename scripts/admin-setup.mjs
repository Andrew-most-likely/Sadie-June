import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = path.join(root, "worker", "wrangler.jsonc");
const wrangler = (args, input) => spawnSync("npx", ["wrangler", ...args, "-c", config], { cwd: root, encoding: "utf8", shell: process.platform === "win32", input, stdio: input === undefined ? ["inherit", "pipe", "pipe"] : ["pipe", "pipe", "pipe"] });

const ask = (question, hidden) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); else if (s === "\r\n" || s === "\n") process.stdout.write(s); };
  rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); });
});

const who = spawnSync("npx", ["wrangler", "whoami"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
if (!/associated with the email|You are logged in/i.test(who.stdout + who.stderr)) {
  console.log("\nSign in to Cloudflare first:\n\n  npx wrangler login\n\nThen run this again.");
  process.exit(1);
}

let text = fs.readFileSync(config, "utf8");
if (!text.includes("kv_namespaces")) {
  const made = spawnSync("npx", ["wrangler", "kv", "namespace", "create", "LOGINS"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  const id = /"id":\s*"([0-9a-f]{32})"/.exec(made.stdout + made.stderr);
  if (!id) { console.log(made.stdout + made.stderr); console.log("\nCould not create the login-limit store."); process.exit(1); }
  text = text.replace('"vars": {', `"kv_namespaces": [{ "binding": "LOGINS", "id": "${id[1]}" }],\n  "vars": {`);
  fs.writeFileSync(config, text);
  console.log("Created the login-limit store.");
}

console.log("\nDeploying the admin site...");
const deploy = wrangler(["deploy"]);
process.stdout.write(deploy.stdout);
if (deploy.status !== 0) { process.stderr.write(deploy.stderr); process.exit(1); }

console.log("\nGitHub token: create one at https://github.com/settings/personal-access-tokens/new");
console.log("  Repository access: Only select repositories, then Sadie-June");
console.log("  Permissions: Contents = Read and write\n");
const token = await ask("Paste the GitHub token: ", true);
if (!token) { console.log("No token given. Run this again when you have it."); process.exit(1); }

let password = await ask("Admin password (leave empty to generate one): ", true);
let generated = false;
if (!password) { password = crypto.randomBytes(9).toString("base64url"); generated = true; }

const secrets = JSON.stringify({ GITHUB_TOKEN: token, ADMIN_PASSWORD: password, SESSION_SECRET: crypto.randomBytes(32).toString("hex") });
const put = wrangler(["secret", "bulk"], secrets);
process.stdout.write(put.stdout);
if (put.status !== 0) { process.stderr.write(put.stderr); process.exit(1); }

console.log("\nDone. Admin site: https://admin.sadiejune.com");
if (generated) console.log("Password: " + password);

console.log("\nNow the 6-digit code step (Google Authenticator).");
spawnSync("node", [path.join(root, "scripts", "admin-2fa.mjs")], { cwd: root, stdio: "inherit" });
