/**
 * npm run setup — installs all six packages, writes their .env files with a
 * shared integration key, and loads demo data. Safe to run again: it never
 * changes a value that is already set, and only seeds databases that are empty.
 *
 *   npm run setup -- --env-only   just the .env files
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...parts) => path.join(root, ...parts);
const LOCAL_MONGO = "mongodb://127.0.0.1:27017";
const secret = () => randomBytes(32).toString("hex");

const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : null);
const valueOf = (text, name) => text?.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1].trim() || "";

/** Creates .env from .env.example, then fills in only what is missing or empty. */
function writeEnv(dir, values = {}) {
  const file = at(dir, ".env");
  const before = read(file);
  let text = before ?? readFileSync(at(dir, ".env.example"), "utf8");
  for (const [name, value] of Object.entries(values)) {
    if (valueOf(text, name)) continue;
    const line = new RegExp(`^${name}=.*$`, "m");
    text = line.test(text) ? text.replace(line, `${name}=${value}`) : `${text.trimEnd()}\n${name}=${value}\n`;
  }
  if (text !== before) writeFileSync(file, text);
  console.log(`${before === null ? "Created" : text === before ? "Kept" : "Updated"} ${dir}/.env`);
  return text;
}

const servers = ["server", "inventory/server", "shop/server"];
const integrationKey = servers.map((dir) => valueOf(read(at(dir, ".env")), "INTEGRATION_KEY")).find(Boolean) || secret();

const surgeEnv = writeEnv("server", {
  MONGO_URI: `${LOCAL_MONGO}/surgeops`,
  JWT_SECRET: secret(),
  INTEGRATION_KEY: integrationKey,
  INVENTORY_API_URL: "http://localhost:5100",
  INTEGRATION_ACCOUNT_EMAIL: "demo@surgeops.local",
});
const inventoryEnv = writeEnv("inventory/server", { JWT_SECRET: secret(), INTEGRATION_KEY: integrationKey });
const shopEnv = writeEnv("shop/server", { INTEGRATION_KEY: integrationKey });
writeEnv("client");

if ([surgeEnv, inventoryEnv, shopEnv].some((text) => valueOf(text, "INTEGRATION_KEY") !== integrationKey)) {
  console.error("\nINTEGRATION_KEY differs between the three server .env files. Make them the same, then run this again.");
  process.exit(1);
}
if (process.argv.includes("--env-only")) process.exit(0);

function npm(dir, ...args) {
  console.log(`\n${dir}: npm ${args.join(" ")}`);
  // Fixed arguments only; the shell is needed to run npm on Windows.
  const { status } = spawnSync(`npm ${args.join(" ")}`, { cwd: at(dir), stdio: "inherit", shell: true });
  if (status !== 0) process.exit(status ?? 1);
}

for (const app of ["server", "client", "inventory/server", "inventory/client", "shop/server", "shop/client"]) {
  if (!existsSync(at(app, "node_modules"))) npm(app, "install", "--no-fund", "--no-audit");
}

// demo:data replaces the demo stores' orders, so only run it on an empty database.
const mongoose = createRequire(at("server/package.json"))("mongoose");
let orders;
try {
  const db = await mongoose.createConnection(valueOf(surgeEnv, "MONGO_URI"), { serverSelectionTimeoutMS: 8000 }).asPromise();
  orders = await db.collection("orders").estimatedDocumentCount();
  await db.close();
} catch (err) {
  console.error(`\nCan't reach MongoDB (${err.message}). Start it, or set MONGO_URI in server/.env and inventory/server/.env, then run this again.`);
  process.exit(1);
}
if (orders === 0) npm("server", "run", "demo:data");
else console.log("\nSurgeOps already has orders, so its demo data was left alone.");
npm("inventory/server", "run", "seed");

console.log("\nReady. Start everything with: npm run dev");
