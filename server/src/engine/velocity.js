const MIN_BASELINE_SAMPLES = 3;

function sumQtyForCategory(orders, category, sku) {
  let total = 0;
  for (const order of orders) {
    for (const item of order.items) {
      if (item.category !== category) continue;
      if (sku && item.sku !== sku) continue;
      total += item.qty;
    }
  }
  return total;
}

function getWindowBounds(referenceTime, windowMinutes, daysAgo = 0) {
  const windowMs = windowMinutes * 60 * 1000;
  const end = new Date(referenceTime.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  const start = new Date(end.getTime() - windowMs);
  return { start, end };
}

function filterOrdersInWindow(orders, start, end) {
  return orders.filter((o) => o.placedAt >= start && o.placedAt < end);
}

function median(nums) {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function calculateCurrentDemand({ orders, category, sku, windowMinutes, referenceTime = new Date() }) {
  const { start, end } = getWindowBounds(referenceTime, windowMinutes, 0);
  const windowOrders = filterOrdersInWindow(orders, start, end);
  return sumQtyForCategory(windowOrders, category, sku);
}

function calculateBaselineDemand({
  orders,
  category,
  sku,
  windowMinutes,
  referenceTime = new Date(),
  lookbackDays = 5,
}) {
  const samples = [];
  for (let day = 1; day <= lookbackDays; day++) {
    const { start, end } = getWindowBounds(referenceTime, windowMinutes, day);
    const windowOrders = filterOrdersInWindow(orders, start, end);
    samples.push(sumQtyForCategory(windowOrders, category, sku));
  }
  return { baseline: median(samples), sampleSize: samples.length, samples };
}

function calculateSurgePercentage(currentDemand, baselineDemand) {
  if (baselineDemand === 0 || baselineDemand === null) return null;
  return ((currentDemand - baselineDemand) / baselineDemand) * 100;
}

module.exports = {
  MIN_BASELINE_SAMPLES,
  calculateCurrentDemand,
  calculateBaselineDemand,
  calculateSurgePercentage,
};