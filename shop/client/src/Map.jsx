import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
const flip = ([a, b]) => [b, a]; // ours are [lng, lat], Leaflet's are [lat, lng]

const badge = (className, html) => L.divIcon({ className: `map-badge ${className}`, html, iconSize: null });
const HOME = '<svg viewBox="0 0 24 24"><path d="m3 11 9-8 9 8M6 9v11h12V9"/></svg>';
const SHOP = '<svg viewBox="0 0 24 24"><path d="M4 10v10h16V10M3 10l2-6h14l2 6zM9 20v-6h6v6"/></svg>';

function useMap(box, tileUrl, options) {
  const [map, setMap] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const made = L.map(box.current, { attributionControl: true, ...options });
    made.attributionControl.setPrefix(false);
    let loaded = 0;
    L.tileLayer(tileUrl, { maxZoom: 19, attribution: CREDIT })
      .on("tileload", () => (loaded++, setFailed(false)))
      .on("tileerror", () => loaded === 0 && setFailed(true))
      .addTo(made);
    const resize = new ResizeObserver(() => made.invalidateSize({ pan: false }));
    resize.observe(box.current);
    setMap(made);
    return () => {
      resize.disconnect();
      made.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [map, failed];
}

/**
 * The pin stays in the middle and the map moves under it. `target` moves the
 * map from outside; `onMove` gets [lng, lat] once the shopper has moved it.
 */
export function PickMap({ tileUrl, stores, radiusKm, start, target, onMove }) {
  const box = useRef(null);
  const moved = useRef(false);
  const report = useRef(onMove);
  report.current = onMove;
  // Zooming keeps the pin where it is.
  const [map, failed] = useMap(box, tileUrl, { scrollWheelZoom: "center", doubleClickZoom: "center", touchZoom: "center" });

  useEffect(() => {
    if (!map) return;
    const reach = L.latLngBounds([]);
    for (const s of stores) {
      L.marker(flip(s.coordinates), { icon: badge("shop", SHOP), keyboard: false, interactive: false }).addTo(map);
      L.circle(flip(s.coordinates), { radius: radiusKm * 1000, color: "#0b7a34", weight: 1.5, fillOpacity: 0.08, interactive: false }).addTo(map);
      reach.extend(L.latLng(flip(s.coordinates)).toBounds(radiusKm * 2000));
    }
    if (start) map.setView(flip(start), 17);
    else if (reach.isValid()) map.fitBounds(reach);
    else map.setView([20.6, 78.9], 4);
    const touched = () => (moved.current = true);
    map.on("dragstart keydown", touched);
    map.on("click", (e) => (touched(), map.panTo(e.latlng)));
    map.on("moveend", () => {
      if (!moved.current) return;
      const { lng, lat } = map.getCenter().wrap();
      report.current([lng, lat]);
    });
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!map || !target) return;
    moved.current = true;
    map.setView(flip(target.location), target.zoom ?? 17, { animate: false });
    report.current(target.location);
  }, [map, target]);

  return (
    <div className="map">
      <div ref={box} className="map-box" role="application" aria-label="Map. Use the arrow keys to move it under the pin." />
      <svg className="map-pin" viewBox="0 0 40 52" aria-hidden="true"><path d="M20 51S37 32 37 18.5a17 17 0 0 0-34 0C3 32 20 51 20 51z" /><circle cx="20" cy="18.5" r="6.5" /></svg>
      {failed && <p className="map-failed" role="status">The map isn't loading. Check your connection.</p>}
    </div>
  );
}

/** A warehouse and a doorstep, just to look at. */
export function ShowMap({ tileUrl, home, store }) {
  const box = useRef(null);
  const [map, failed] = useMap(box, tileUrl, { scrollWheelZoom: false, dragging: false, keyboard: false, zoomControl: false, doubleClickZoom: false, touchZoom: false, boxZoom: false });
  useEffect(() => {
    if (!map) return;
    const at = [L.marker(flip(home), { icon: badge("home", HOME), interactive: false })];
    if (store) at.push(L.marker(flip(store), { icon: badge("shop", SHOP), interactive: false }));
    const group = L.featureGroup(at).addTo(map);
    if (store) map.fitBounds(group.getBounds(), { padding: [44, 44], maxZoom: 16 });
    else map.setView(flip(home), 16);
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="map">
      <div ref={box} className="map-box" role="img" aria-label="Map of the delivery address and the warehouse" />
      {failed && <p className="map-failed">The map isn't loading.</p>}
    </div>
  );
}
