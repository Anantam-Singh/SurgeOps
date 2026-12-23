/** npm run dev — runs all three apps, each with its own server and website. Ctrl+C stops them. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = (name, dir) => ({ name, dir, args: ["node_modules/nodemon/bin/nodemon.js", "--quiet", "--watch", "src", "src/server.js"] });
const site = (name, dir, port) => ({ name, dir, args: ["node_modules/vite/bin/vite.js", `--port=${port}`, "--strictPort"] });

const processes = [
  server("surgeops", "server"),
  server("inventory", "inventory/server"),
  server("shop", "shop/server"),
  site("surgeops-web", "client", 3000),
  site("inventory-web", "inventory/client", 3100),
  site("shop-web", "shop/client", 3200),
];

const missing = processes.filter((p) => !existsSync(path.join(root, p.dir, "node_modules")));
if (missing.length) {
  console.error(`Not installed yet: ${missing.map((p) => p.dir).join(", ")}. Run: npm run setup`);
  process.exit(1);
}

const children = processes.map(({ name, dir, args }) => {
  const child = spawn(process.execPath, args, { cwd: path.join(root, dir), stdio: ["ignore", "pipe", "pipe"] });
  const print = (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) if (line.trim()) console.log(`${name.padEnd(14)}| ${line}`);
  };
  child.stdout.on("data", print);
  child.stderr.on("data", print);
  child.on("exit", (code) => code && console.log(`${name.padEnd(14)}| stopped (code ${code})`));
  return child;
});

const stop = () => {
  children.forEach((child) => child.kill());
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

console.log("SurgeOps   http://localhost:3000\nInventory  http://localhost:3100\nShop       http://localhost:3200\n");
