#!/usr/bin/env node
/**
 * run.js — SurgeOps model evaluation.
 *
 *   npm run eval                    synthetic benchmark (detector + forecaster), offline
 *   npm run eval -- --source=db     forecaster backtest on your MongoDB orders (read-only)
 *   npm run eval -- --source=all    both
 *   options: --seed=42 --days=14 --out=eval/reports
 *            --weekend-spread=0.15   each store its own weekend lift (default: all 1.25x)
 *
 * Writes eval/reports/eval-report.md (human-readable) and eval-report.json (all numbers).
 */

const fs = require("fs");
const path = require("path");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const SOURCE = args.source || "synthetic";
const SEED = Number(args.seed ?? 42);
const DAYS = Number(args.days ?? 14);
const WEEKEND_SPREAD = Number(args["weekend-spread"] ?? 0);
const OUT_DIR = path.resolve(__dirname, "..", args.out || "eval/reports");

// The production row sampler uses Math.random: reseed it before each phase so
// every section is reproducible on its own, whichever --source runs.
const { buildWorld, mulberry32 } = require("./syntheticWorld");
const reseed = () => { Math.random = mulberry32(SEED + 7); };

const { evaluateDetector, evaluateRule } = require("./detectorEval");
const { evaluateForecastSynthetic, evaluateForecastHoldout } = require("./forecastEval");
const { buildMarkdown, scorecard } = require("./report");
const { MODEL_VERSION } = require("../src/engine/ml/demandForecastModel");

async function loadFromMongo() {
  const dns = require("dns");
  dns.setServers(["8.8.8.8", "8.8.4.4"]);
  require("dotenv").config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });
  const mongoose = require("mongoose");
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set in server/.env");
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  // Read-only: find() only.
  const [areas, orders, products, festivals] = await Promise.all([
    db.collection("areas").find({}).toArray(),
    db.collection("orders").find({}, { projection: { areaId: 1, items: 1, placedAt: 1, metadata: 1 } }).toArray(),
    db.collection("products").find({}, { projection: { category: 1 } }).toArray(),
    db.collection("festivals").find({}).toArray(),
  ]);
  await mongoose.disconnect();
  const categories = [...new Set(products.map((p) => p.category))];
  const festivalsByCity = {};
  for (const f of festivals) (festivalsByCity[f.city] ||= []).push(f);
  for (const o of orders) o.placedAt = new Date(o.placedAt);
  return { areas, orders, categories: categories.length ? categories : ["beverages", "snacks", "essentials"], festivalsByCity };
}

function log(msg) {
  process.stdout.write(`${msg}\n`);
}

async function main() {
  const t0 = Date.now();
  const result = { meta: { generatedAt: new Date().toISOString(), modelVersion: MODEL_VERSION, seed: SEED, days: DAYS, weekendSpread: WEEKEND_SPREAD, stores: 8, source: SOURCE } };

  if (SOURCE === "synthetic" || SOURCE === "all") {
    log(`Building synthetic benchmark (seed ${SEED}, ${DAYS} days${WEEKEND_SPREAD ? `, weekend spread ${WEEKEND_SPREAD}` : ""})…`);
    const world = buildWorld({ seed: SEED, days: DAYS, weekendSpread: WEEKEND_SPREAD });
    result.meta.stores = world.areas.length;
    log(`  ${world.orders.length.toLocaleString()} orders, ${world.events.length} injected events`);

    reseed();
    log("Scoring surge detector…");
    result.detector = evaluateDetector(world);
    result.rule = await evaluateRule(world);

    reseed();
    log("Backtesting demand forecast model (rolling origin)…");
    result.forecast = await evaluateForecastSynthetic(world);
  }

  if (SOURCE === "db" || SOURCE === "all") {
    log("Loading orders from MongoDB (read-only)…");
    const data = await loadFromMongo();
    log(`  ${data.orders.length.toLocaleString()} orders across ${data.areas.length} stores`);
    reseed();
    log("Backtesting demand forecast model on real orders…");
    result.realForecast = await evaluateForecastHoldout(data);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const md = buildMarkdown(result);
  fs.writeFileSync(path.join(OUT_DIR, "eval-report.md"), md);
  fs.writeFileSync(path.join(OUT_DIR, "eval-report.json"), JSON.stringify(result, null, 2));

  log("");
  if (result.detector || result.forecast) log(scorecard(result));
  if (result.realForecast && !result.realForecast.skipped) {
    const fmt = (m, best) =>
      `accuracy ${(m.forecastAccuracy * 100).toFixed(1)}%, MAE ${m.mae.toFixed(2)}, R² ${m.r2?.toFixed(3)}, skill vs best naive ${((1 - m.mae / best.mae) * 100).toFixed(1)}%`;
    const rf = result.realForecast;
    log(`\nReal-data forecast (all hours):      ${fmt(rf.model, rf.bestBaseline)}`);
    if (rf.withoutSpikes?.spikeHours) {
      log(`Real-data forecast (without ${rf.withoutSpikes.spikeHours} burst hours): ${fmt(rf.withoutSpikes.model, rf.withoutSpikes.bestBaseline)}`);
    }
  }
  log(`\nFull report: ${path.relative(process.cwd(), path.join(OUT_DIR, "eval-report.md"))} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
