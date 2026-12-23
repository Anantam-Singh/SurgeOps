function getCategoryStock(area, category) {
  const stock = area.categoryStock?.get
    ? area.categoryStock.get(category)
    : area.categoryStock?.[category];
  return stock ?? { maxUnits: 0, currentUnits: 0 };
}

function computeDeficit(area, category) {
  const { maxUnits, currentUnits } = getCategoryStock(area, category);
  const bufferTarget = maxUnits * (area.capacity.reorderBufferPct / 100);
  return Math.max(bufferTarget - currentUnits, 0);
}

function computeSurplus(area, category) {
  const { maxUnits, currentUnits } = getCategoryStock(area, category);
  const bufferTarget = maxUnits * (area.capacity.reorderBufferPct / 100);
  return Math.max(currentUnits - bufferTarget, 0);
}

function haversineKm(coordsA, coordsB) {
  const [lngA, latA] = coordsA;
  const [lngB, latB] = coordsB;
  const R = 6371;
  const dLat = ((latB - latA) * Math.PI) / 180;
  const dLng = ((lngB - lngA) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((latA * Math.PI) / 180) * Math.cos((latB * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function scoreCandidate(source, target, perishableRisk) {
  const distanceKm = haversineKm(source.geo.coordinates, target.geo.coordinates);
  const perishablePenalty = perishableRisk === "high" ? 2 : perishableRisk === "medium" ? 1 : 0;
  return distanceKm + perishablePenalty * 5;
}

function findBestSource({ targetArea, candidateAreas, category, deficit, perishableRisk }) {
  const viable = candidateAreas
    .map((area) => ({ area, surplus: computeSurplus(area, category) }))
    .filter(
      ({ area, surplus }) =>
        area._id.toString() !== targetArea._id.toString() && surplus > 0 && surplus >= deficit * 0.2
    );

  if (viable.length === 0) return null;

  const scored = viable.map(({ area, surplus }) => ({
    area,
    surplus,
    score: scoreCandidate(area, targetArea, perishableRisk),
  }));

  scored.sort((a, b) => a.score - b.score);
  const best = scored[0];

  const transferQty = Math.floor(Math.min(deficit, best.surplus));
  const distanceKm = haversineKm(best.area.geo.coordinates, targetArea.geo.coordinates);

  return {
    sourceAreaId: best.area._id,
    transferQty,
    reason: {
      sourceSurplusUnits: Math.floor(best.surplus),
      targetDeficitUnits: Math.floor(deficit),
      distanceKm: Math.round(distanceKm * 10) / 10,
      perishableRisk,
    },
  };
}

module.exports = { getCategoryStock, computeDeficit, computeSurplus, findBestSource, haversineKm };