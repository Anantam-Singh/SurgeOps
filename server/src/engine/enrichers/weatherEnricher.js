const WEATHER_CATEGORY_IMPACT = {
  Rain: { category: "rainwear", multiplier: 1.8 },
  Drizzle: { category: "rainwear", multiplier: 1.4 },
  Thunderstorm: { category: "rainwear", multiplier: 2.0 },
  Clear: { category: "beverages", multiplier: 1.3 },
  Clouds: null,
  Snow: { category: "rainwear", multiplier: 1.5 },
};

async function fetchCurrentWeather(area) {
  const apiKey = process.env.OPENWEATHER_API_KEY;
  if (!apiKey) {
    console.warn("OPENWEATHER_API_KEY not set — skipping weather enrichment");
    return null;
  }

  const [lng, lat] = area.geo.coordinates;
  const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&appid=${apiKey}&units=metric`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`OpenWeatherMap request failed: ${res.status}`);
      return null;
    }
    const data = await res.json();
    return {
      condition: data.weather?.[0]?.main ?? "Unknown",
      description: data.weather?.[0]?.description ?? "",
      tempC: data.main?.temp ?? null,
    };
  } catch (err) {
    console.error("OpenWeatherMap fetch error:", err.message);
    return null;
  }
}

function deriveWeatherImpact(weather) {
  if (!weather) return null;
  const impact = WEATHER_CATEGORY_IMPACT[weather.condition];
  return impact ? { ...impact, source: "weather", condition: weather.condition } : null;
}

module.exports = { fetchCurrentWeather, deriveWeatherImpact, WEATHER_CATEGORY_IMPACT };