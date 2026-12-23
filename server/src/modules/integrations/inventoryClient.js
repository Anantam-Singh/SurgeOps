/**
 * inventoryClient.js
 * Calls from SurgeOps to the Inventory app. Inventory owns the stock of every
 * store linked to it, so an approved transfer is carried out there.
 */

const { INVENTORY_API_URL, INTEGRATION_KEY } = require("../../config/env");
const AppError = require("../../middleware/AppError");

/** Safe to repeat: Inventory moves the stock once per recommendation id. */
async function requestTransfer({ recommendationId, fromStoreId, toStoreId, category, units }) {
  let body;
  try {
    const res = await fetch(new URL("/api/internal/transfers", INVENTORY_API_URL), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-integration-key": INTEGRATION_KEY ?? "" },
      body: JSON.stringify({ ref: recommendationId, fromStoreId, toStoreId, category, units }),
      signal: AbortSignal.timeout(10000),
    });
    body = await res.json();
  } catch {
    throw new AppError("INVENTORY_UNAVAILABLE", "Can't reach the Inventory app, so no stock was confirmed as moved. Try again.", 502);
  }
  if (!body?.success) {
    throw new AppError(body?.error?.code ?? "INVENTORY_ERROR", body?.error?.message ?? "Inventory refused the transfer.", 409);
  }
  return body.data; // { movedUnits, lines }
}

module.exports = { requestTransfer };
