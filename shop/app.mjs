/**
 * node app.mjs setup   installs the server and the website and writes server/.env
 * node app.mjs dev     runs both; Ctrl+C stops them
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const at = (...parts) => path.join(path.dirname(fileURLToPath(import.meta.url)), ...parts);
const { port, makesKey } = JSON.parse(readFileSync(at("package.json"), "utf8")).config;

if (process.argv[2] === "setup") {
  if (!existsSync(at("server/.env"))) {
    // Stockroom makes the shared key and its own secret; Jhatpat is given the key.
    const example = readFileSync(at("server/.env.example"), "utf8");
    const filled = makesKey ? example.replace(/^(JWT_SECRET|INTEGRATION_KEY)=$/gm, (_, name) => `${name}=${randomBytes(32).toString("hex")}`) : example;
    writeFileSync(at("server/.env"), filled);
    console.log(makesKey ? "Created server/.env. Jhatpat and SurgeOps need the same INTEGRATION_KEY." : "Created server/.env. Copy INTEGRATION_KEY into it from Stockroom's server/.env.");
  }
  for (const dir of ["server", "client"]) {
    const { status } = spawnSync("npm install --no-fund --no-audit", { cwd: at(dir), stdio: "inherit", shell: true });
    if (status) process.exit(status);
  }
  console.log("Ready. Start it with: npm run dev");
} else {
  const run = (dir, ...args) => spawn(process.execPath, args, { cwd: at(dir), stdio: "inherit" });
  const children = [run("server", "node_modules/nodemon/bin/nodemon.js", "--quiet", "--watch", "src", "src/server.js"), run("client", "node_modules/vite/bin/vite.js", `--port=${port}`, "--strictPort")];
  process.on("SIGINT", () => (children.forEach((c) => c.kill()), process.exit(0)));
}
