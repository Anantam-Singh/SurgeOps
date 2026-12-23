/** Calls to the Inventory and SurgeOps servers. */
const { INVENTORY_API_URL, SURGEOPS_API_URL, INTEGRATION_KEY } = require("./config");

const SURGE_CACHE_MS = 5000;

class ShopError extends Error {
  constructor(code, message, status, data = null) {
    super(message);
    Object.assign(this, { code, status, data });
  }
}

async function call(base, path, { method = "GET", body, timeout = 10000 } = {}) {
  const res = await fetch(new URL(path, base), {
    method,
    headers: { "Content-Type": "application/json", "x-integration-key": INTEGRATION_KEY },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  return { status: res.status, body: await res.json() };
}

async function inventory(path, options) {
  let res;
  try {
    res = await call(INVENTORY_API_URL, `/api/internal${path}`, options);
  } catch {
    throw new ShopError("SHOP_CLOSED", "The shop can't check its shelves right now. Try again in a minute.", 503);
  }
  if (res.body.success) return res.body.data;
  if (res.status === 401 || res.status >= 500) {
    console.error(`Inventory: ${res.body.error?.message}`);
    throw new ShopError("SHOP_CLOSED", "The shop can't check its shelves right now. Try again in a minute.", 503);
  }
  throw new ShopError(res.body.error.code, res.body.error.message, res.status);
}

let cache = { at: 0, surges: [], live: false };
let pending = null;

/**
 * Surges at every store. If SurgeOps can't be reached the shop keeps selling
 * at normal prices and limits.
 */
async function getSurges() {
  if (Date.now() - cache.at < SURGE_CACHE_MS) return cache;
  pending ??= call(SURGEOPS_API_URL, "/api/integrations/inventory/surges", { timeout: 4000 })
    .then(({ body }) => {
      if (!body.success) throw new Error(body.error?.message);
      cache = { at: Date.now(), surges: body.data, live: true };
    })
    .catch((err) => {
      if (cache.live || cache.at === 0) console.warn(`SurgeOps unavailable, selling at normal prices: ${err.message}`);
      cache = { at: Date.now(), surges: [], live: false };
    })
    .finally(() => {
      pending = null;
    });
  await pending;
  return cache;
}

/** On free hosting the other two apps fall asleep. Waking them while this one starts saves shoppers the wait. */
function wakeOthers() {
  for (const base of [INVENTORY_API_URL, SURGEOPS_API_URL]) {
    call(base, "/api/health", { timeout: 90000 }).catch(() => {}); // shoppers see a message if it stays away
  }
}

module.exports = { inventory, getSurges, wakeOthers, ShopError };
