/**
 * dailyForecast.service.js
 * Today's and tomorrow's expected sales per store and category, and whether
 * the stock on hand covers them. Days run from midnight to midnight, server time.
 */

const areaRepository = require("../areas/area.repository");
const orderRepository = require("../orders/order.repository");
const { forecastDay, recentAccuracy } = require("../../engine/dailyForecast");
const { occasionsNear, occasionEffect } = require("../../engine/occasions");
const env = require("../../config/env");

const HISTORY_DAYS = 42; // four weeks to forecast from, two more to check the correction on

const midnight = (now, days = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
const dayKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Pure part: rows of { areaId, category, day, units } to forecasts. */
function buildForecast({ areas, sales, now, occasions = true }) {
  const units = new Map(sales.map((s) => [`${s.day}|${s.areaId}|${s.category}`, s.units]));
  const categories = [...new Set(sales.map((s) => s.category))].sort();
  const ids = areas.map((a) => a._id.toString());
  const sold = (day, id, category) => units.get(`${day}|${id}|${category}`) ?? 0;

  const today = dayKey(midnight(now));
  const past = Array.from({ length: HISTORY_DAYS }, (_, i) => dayKey(midnight(now, i - HISTORY_DAYS)));
  const firstDay = past.findIndex((day) => sales.some((s) => s.day === day));
  let days = firstDay < 0 ? [] : past.slice(firstDay);
  if (days.length > 14) days = days.slice(1); // the first day may have started halfway

  const history = days.map((day) => ids.map((id) => categories.map((c) => sold(day, id, c))));
  const firstWeekday = midnight(now, -days.length).getDay();
  const tomorrow = dayKey(midnight(now, 1));
  const expected = (ahead, day) => {
    const near = occasions ? occasionsNear(day) : [];
    return forecastDay(history, ahead, { firstWeekday }).map((row) =>
      row.map((units, c) => (units === null ? null : Math.round(units * occasionEffect(near, categories[c]))))
    );
  };
  const forToday = expected(1, today);
  const forTomorrow = expected(2, tomorrow);

  const rows = areas.flatMap((area, a) =>
    categories.map((category, c) => {
      const todayUnits = forToday[a]?.[c] ?? null;
      const tomorrowUnits = forTomorrow[a]?.[c] ?? null;
      const soldToday = sold(today, ids[a], category);
      const level = area.categoryStock?.get?.(category) ?? area.categoryStock?.[category];
      const stock = level ? level.currentUnits : null;
      // Stock has to last through the rest of today and all of tomorrow.
      const needed = tomorrowUnits === null ? null : Math.max(0, todayUnits - soldToday) + tomorrowUnits;
      return {
        areaId: ids[a],
        category,
        today: todayUnits,
        soldToday,
        tomorrow: tomorrowUnits,
        stock,
        shortBy: needed === null || stock === null ? 0 : Math.max(0, needed - stock),
      };
    })
  );
  return {
    tomorrow,
    occasions: occasions ? occasionsNear(tomorrow) : [],
    historyDays: days.length,
    accuracy: recentAccuracy(history, { firstWeekday }),
    rows,
  };
}

async function getDailyForecast({ ownerId, now = new Date() }) {
  const areas = await areaRepository.findAll({ ownerId });
  const sales = await orderRepository.dailyUnits(areas.map((a) => a._id.toString()), midnight(now, -HISTORY_DAYS), now);
  return buildForecast({ areas, sales, now, occasions: env.OCCASION_EFFECTS });
}

module.exports = { getDailyForecast, buildForecast };
