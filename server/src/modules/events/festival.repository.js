const Festival = require("./festival.model");

async function create(data) {
  return Festival.create(data);
}

async function findActiveOrUpcoming(city, referenceDate, lookaheadDays = 3) {
  const lookaheadEnd = new Date(referenceDate.getTime() + lookaheadDays * 24 * 60 * 60 * 1000);
  return Festival.find({
    city,
    startDate: { $lte: lookaheadEnd },
    endDate: { $gte: referenceDate },
  });
}

async function findAll(filters = {}) {
  const query = {};
  if (filters.city) query.city = filters.city;
  return Festival.find(query).sort({ startDate: 1 });
}

module.exports = { create, findActiveOrUpcoming, findAll };