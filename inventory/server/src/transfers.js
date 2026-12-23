const { Store, Product, Stock, Movement, Transfer } = require("./models");
const { AppError, badRequest, notFound } = require("./lib/errors");
const stock = require("./stock");

/**
 * SurgeOps recommends moving N units of a category; this decides which
 * products those are. Each unit goes to whichever product is emptiest at the
 * receiving store, as long as the sending store stays above its own reorder
 * level and the receiving shelf has room.
 *
 * @param {{sku, from: {onHand, capacity}, to: {onHand, capacity}}[]} rows
 */
function allocate(rows, units, reorderBufferPct) {
  const lines = rows
    .map(({ sku, from, to }) => ({
      sku,
      qty: 0,
      level: to.onHand,
      capacity: to.capacity,
      limit: Math.min(from.onHand - Math.ceil((from.capacity * reorderBufferPct) / 100), to.capacity - to.onHand),
    }))
    .filter((l) => l.limit > 0);

  for (let left = units; left > 0; left--) {
    let emptiest = null;
    for (const line of lines) {
      if (line.qty >= line.limit) continue;
      if (!emptiest || (line.level + line.qty) / line.capacity < (emptiest.level + emptiest.qty) / emptiest.capacity) emptiest = line;
    }
    if (!emptiest) break;
    emptiest.qty += 1;
  }
  return lines.filter((l) => l.qty > 0).map(({ sku, qty }) => ({ sku, qty }));
}

/** `ref` identifies the recommendation, so approving it twice moves stock once. */
async function transfer({ ref, fromStoreId, toStoreId, category, units }) {
  const requestedUnits = Number(units);
  if (typeof ref !== "string" || !ref || !Number.isInteger(requestedUnits) || requestedUnits < 1 || requestedUnits > 10000) {
    throw badRequest("ref and a whole number of units are required.");
  }

  const previous = await Transfer.findOne({ ref });
  if (previous) return finished(previous);

  const [from, to] = await Promise.all([Store.findById(fromStoreId), Store.findById(toStoreId)]);
  if (!from || !to || from._id.equals(to._id)) throw notFound("Both stores must exist and be different.");

  const skus = await Product.distinct("sku", { category });
  const [fromRows, toRows] = await Promise.all([
    Stock.find({ storeId: from._id, sku: { $in: skus } }),
    Stock.find({ storeId: to._id, sku: { $in: skus } }),
  ]);
  const rows = fromRows.flatMap((f) => {
    const t = toRows.find((r) => r.sku === f.sku);
    return t ? [{ sku: f.sku, from: f, to: t }] : [];
  });
  const plan = allocate(rows, requestedUnits, from.reorderBufferPct);
  if (plan.length === 0) {
    throw new AppError("NOTHING_TO_MOVE", `${from.name} has no spare ${category}, or ${to.name} has no room for more.`, 409);
  }

  let doc;
  try {
    doc = await Transfer.create({ ref, fromStoreId: from._id, toStoreId: to._id, category, requestedUnits });
  } catch (err) {
    if (err.code === 11000) return finished(await Transfer.findOne({ ref }));
    throw err;
  }

  const movements = [];
  for (const { sku, qty } of plan) {
    // A sale may have taken the spare units since the plan was made: skip that line.
    const sent = await stock.take(from._id, sku, qty);
    if (!sent) continue;
    const received = await stock.put(to._id, sku, qty);
    movements.push(
      stock.record("transfer_out", sent, -qty, { ref, note: `To ${to.name}` }),
      stock.record("transfer_in", received, qty, { ref, note: `From ${from.name}` })
    );
    doc.lines.push({ sku, qty });
    doc.movedUnits += qty;
  }
  await Movement.insertMany(movements);
  doc.status = "done";
  await doc.save();
  stock.changed();
  return doc;
}

function finished(doc) {
  if (doc?.status === "done") return doc;
  throw new AppError("IN_PROGRESS", "This transfer is already being made.", 409);
}

module.exports = { transfer, allocate };
