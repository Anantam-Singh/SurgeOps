import { client } from "./client";

// Expected units for the whole of tomorrow, per store × category, against stock on hand.
export const getDailyForecast = () => client.get("/api/analytics/daily-forecast");
