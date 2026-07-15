const festivalRepository = require("../../modules/events/festival.repository");

async function deriveFestivalImpacts(city, referenceDate = new Date()) {
  const festivals = await festivalRepository.findActiveOrUpcoming(city, referenceDate);

  const impacts = [];
  for (const festival of festivals) {
    for (const impact of festival.categoryImpacts) {
      impacts.push({
        category: impact.category,
        multiplier: impact.multiplier,
        source: "festival",
        festivalName: festival.name,
      });
    }
  }
  return impacts;
}

module.exports = { deriveFestivalImpacts };