import React, { useEffect, useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { getDailyForecast } from "../../api/analytics.api";
import { capitalize } from "../../lib/format";

const REFRESH_MS = 5 * 60 * 1000; // a daily figure doesn't need the 20 s refresh

/** Tomorrow's expected sales for every store × category, and where stock won't cover them. */
export const DailyForecast = ({ categories }) => {
  const { areas } = usePlatform();
  const [forecast, setForecast] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const load = () =>
      getDailyForecast().then(
        (data) => current && (setForecast(data), setFailed(false)),
        () => current && setFailed(true)
      );
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [areas.length]);

  if (areas.length === 0) return null;

  const rowFor = (areaId, category) => forecast?.rows.find((r) => r.areaId === areaId && r.category === category);
  const ready = forecast?.rows.some((r) => r.tomorrow !== null);
  const short = forecast?.rows.filter((r) => r.shortBy > 0).length ?? 0;
  const day = forecast && new Date(`${forecast.tomorrow}T00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  const WHEN = ["that day", "the day after", "two days after", "three days after"];
  const near = (forecast?.occasions ?? []).map((o) => `${o.name} (${WHEN[o.daysUntil]})`).join(", ");

  return (
    <section className="card overflow-hidden">
      <div className="card-p !pb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="section-title">Expected sales tomorrow{day && `, ${day}`}</h3>
          <p className="text-[12px] text-slate-500 mt-0.5">
            Units for the whole day. Below each: stock on hand, or how much it falls short of the rest of today and tomorrow.
            {forecast?.accuracy != null && ` Over the last 7 days these forecasts were ${Math.round(forecast.accuracy * 100)}% accurate.`}
          </p>
          {ready && near && (
            <p className="text-[12px] text-slate-700 mt-1">
              Coming up: {near}. Some figures are raised for it, by an estimate from US shops, not yet from yours.
            </p>
          )}
        </div>
        {ready && <span className={`badge ${short ? "badge-warn" : "badge-ok"}`}>{short ? `${short} running short` : "Stock covers it"}</span>}
      </div>

      {!ready ? (
        <p className="px-6 pb-6 text-[13px] text-slate-500">
          {failed ? "The forecast couldn't be loaded. It will try again in a few minutes." : forecast ? "Needs a full week of sales first." : "Working out tomorrow's sales…"}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-y border-hairline bg-slate-50/60">
                <th className="label h-10 px-4 pl-6 font-medium">Store</th>
                {categories.map((c) => (
                  <th key={c} className="label h-10 px-4 text-right font-medium">{capitalize(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {areas.map((area) => (
                <tr key={area._id}>
                  <td className="px-4 pl-6 py-2.5 text-[13px] font-medium text-slate-900">{area.name}</td>
                  {categories.map((c) => {
                    const r = rowFor(area._id, c);
                    return (
                      <td key={c} className={`px-4 py-2.5 text-right ${r?.shortBy ? "text-amber-700 bg-amber-50" : "text-slate-900"}`}>
                        <span className="num text-[13px] font-semibold block">{r?.tomorrow ?? "—"}</span>
                        <span className={`num text-[11px] whitespace-nowrap ${r?.shortBy ? "" : "text-slate-500"}`}>
                          {r?.shortBy ? `short by ${r.shortBy}` : r?.stock != null ? `${r.stock} in stock` : ""}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export default DailyForecast;
