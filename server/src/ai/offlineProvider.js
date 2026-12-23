const AIProvider = require("./aiProvider.interface");

/**
 * OfflineProvider
 * Deterministic, template-based reasoning generator — no external API, no
 * cost, never unavailable. It is the default provider (AI_PROVIDER=offline)
 * and also the automatic fallback when a real LLM provider errors out, so
 * every recommendation gets a natural-language explanation regardless of
 * whether an API key is configured. Only references numbers already present
 * in the context object (same rule the LLM providers are prompted with).
 */
class OfflineProvider extends AIProvider {
  async generateRationale(context) {
    if (context.outlook) return { rationale: explainOutlook(context), confidence: context.outlook.chanceShort };
    const {
      area,
      category,
      transferQty,
      reorderBufferPct,
      source,
      targetDeficitUnits,
      mlForecast,
    } = context;

    const sentences = [];

    if (mlForecast?.predictedDemandNextWindow != null) {
      const driverText = mlForecast.topDrivers?.length
        ? ` driven mainly by ${formatDrivers(mlForecast.topDrivers)}`
        : "";
      sentences.push(
        // confidence = the model's chance of a hit (within ±20% or ±2 units).
        `The demand forecast model predicts ${count(mlForecast.predictedDemandNextWindow)} of ${category} demand in ${area} over the next window${driverText}, with ${Math.round(
          (mlForecast.confidence ?? 0) * 100
        )}% confidence the actual lands within ±20% or 2 units of that.`
      );
    } else {
      sentences.push(`${capitalize(category)} demand in ${area} has crossed the surge threshold for this window.`);
    }

    if (transferQty > 0 && source?.area) {
      sentences.push(
        `Recommending a transfer of ${count(transferQty)} from ${source.area} (${count(source.surplusUnits)} surplus, ${source.distanceKm}km away) to close a ${targetDeficitUnits}-unit gap against the ${reorderBufferPct}% reorder buffer.`
      );
    } else if (transferQty > 0) {
      sentences.push(
        `Recommending a transfer of ${count(transferQty)} to close a ${targetDeficitUnits}-unit gap against the ${reorderBufferPct}% reorder buffer.`
      );
    } else {
      sentences.push(
        `No fulfillment center currently has enough surplus stock to cover the ${targetDeficitUnits}-unit gap — flagging for manual procurement.`
      );
    }

    return { rationale: sentences.join(" "), confidence: mlForecast?.confidence ?? 0.6 };
  }
}

/** For a suggestion of engine/recommender/transferPlanner.js. */
function explainOutlook({ area, category, transferQty, outlook: o }) {
  const left = o.targetStock > 0 ? `has ${count(o.targetStock)} of ${category} left` : `is out of ${category}`;
  const until =
    o.targetStock <= 0 ? "" : o.hoursLeft === null ? ", so it may run short" : `, so it would run out in about ${o.hoursLeft} ${o.hoursLeft === 1 ? "hour" : "hours"}`;
  const sentences = [`${area} ${left} and should sell about ${o.targetSales} in the next ${o.planHours} hours${o.surge ? " during this surge" : ""}${until}.`];
  if (transferQty > 0 && o.sourceName) {
    const own = `${o.sourceName} has ${o.sourceStock} and should sell about ${o.sourceSales} itself`;
    const keeps = o.sourceStock - transferQty;
    // Sometimes a likely sale there is worth a doubtful one here. Say so.
    sentences.push(keeps >= o.sourceSales || !(o.salesLost >= 1) ? `${own}, so it can send ${transferQty}.` : `${own}. Sending ${transferQty} leaves it ${keeps}, which may cost it about ${o.salesLost} ${o.salesLost === 1 ? "sale" : "sales"}.`);
    const waste = o.wasteAvoided >= 1 ? ` and keep about ${count(o.wasteAvoided)} from going to waste` : "";
    sentences.push(`That should save about ${o.salesSaved} ${o.salesSaved === 1 ? "sale" : "sales"}${o.salesLost >= 1 ? " in all" : ""}${waste}, for a trip of ${o.distanceKm} km.`);
  } else {
    sentences.push(`No other store can spare any, so order about ${count(o.targetDeficitUnits)} from your supplier.`);
  }
  return sentences.join(" ");
}

const count = (n) => `${n} ${n === 1 ? "unit" : "units"}`;

function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function formatDrivers(drivers) {
  if (drivers.length === 1) return drivers[0];
  return `${drivers.slice(0, -1).join(", ")} and ${drivers[drivers.length - 1]}`;
}

module.exports = OfflineProvider;
