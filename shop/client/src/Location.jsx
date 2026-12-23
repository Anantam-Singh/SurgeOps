import { Suspense, lazy, useEffect, useState } from "react";
import { api } from "./api";
import { km, locate, pointQuery, useService } from "./delivery";
import Dialog from "./Dialog";

const PickMap = lazy(() => import("./Map").then((m) => ({ default: m.PickMap })));
const LABELS = ["Home", "Work", "Other"];

/** "Service not available", and how far off it is. */
export function Unavailable({ service, radiusKm }) {
  return (
    <p className="rush" role="status">
      <strong>Service not available here.</strong> The nearest warehouse, {service.store.name}, is {km(service.distanceKm)} away. We deliver within {radiusKm} km.
    </p>
  );
}

function PlaceSearch({ near, onPick }) {
  const [text, setText] = useState("");
  const [state, setState] = useState({}); // { busy } | { places } | { error }
  async function search(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setState({ busy: true });
    try {
      const places = await api(`/places/search?${new URLSearchParams({ q: text.trim(), ...(near && { lng: near[0], lat: near[1] }) })}`);
      setState(places.length ? { places } : { error: "No place found. Try the street or area name." });
    } catch (err) {
      setState({ error: err.message });
    }
  }
  return (
    <form className="place-search" onSubmit={search} role="search">
      <div className="field-row">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search for an area or street" aria-label="Search for a place" maxLength={120} enterKeyHint="search" />
        <button className="add" disabled={state.busy}>{state.busy ? "Finding…" : "Find"}</button>
      </div>
      {state.error && <p className="stock-note" role="alert">{state.error}</p>}
      {state.places && (
        <ul className="places">
          {state.places.map((p) => (
            <li key={`${p.location}${p.label}`}>
              <button type="button" onClick={() => (setState({}), onPick(p.location))}>{p.label}<small>{p.detail}</small></button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

/**
 * Two steps: the place on the map, then (for an address) the details.
 * `request`: { address?, needDetails, step?, goTo? }.
 */
export default function LocationDialog({ request, config, stores, addresses, profile, onClose }) {
  const { address, needDetails } = request;
  const [step, setStep] = useState(request.step ?? "map");
  const from = address?.location ? address : addresses.place;
  const [location, setLocation] = useState(from?.location ?? null);
  const [target, setTarget] = useState(request.goTo ? { location: request.goTo, zoom: 15 } : null);
  const [area, setArea] = useState(from?.area ?? null); // null while looking it up
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(() => ({
    label: LABELS.find((l) => !addresses.list.some((a) => a.label === l)) ?? "Other",
    name: profile.name, phone: profile.phone, house: "", area: "", ...address,
  }));
  const service = useService(location);

  // Only looked up once the map has rested, to stay within the lookup's limits.
  const [toLookUp, setToLookUp] = useState(null);
  useEffect(() => {
    if (!toLookUp) return;
    let current = true;
    const timer = setTimeout(async () => {
      const found = config.placeSearch ? await api(`/places/at?${pointQuery(toLookUp)}`).catch(() => null) : null;
      if (current) setArea(found?.address ?? "");
    }, 600);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [toLookUp, config.placeSearch]);

  function move(to) {
    setLocation(to);
    setArea(null);
    setError(null);
    setToLookUp(to);
  }

  async function useMine() {
    setLocating(true);
    setError(null);
    try {
      setTarget({ location: await locate() });
    } catch (err) {
      setError(err.message);
    }
    setLocating(false);
  }

  function confirmPlace() {
    if (needDetails) {
      // An address typed before the map existed keeps its own words.
      const typed = address && !address.location;
      setDraft((d) => ({ ...d, area: (!typed && area) || d.area || area }));
      setStep("details");
    } else {
      addresses.setSpot({ location, area: area || `near ${service.store.name}` });
      onClose();
    }
  }

  const field = (name) => ({ value: draft[name], onChange: (e) => setDraft({ ...draft, [name]: e.target.value }) });
  const withPlace = addresses.list.filter((a) => a.location);

  return (
    <Dialog label="Delivery address" onClose={onClose} className="sheet">
      <div className="drawer-head">
        <h2>{step === "map" ? "Where should we deliver?" : "Address details"}</h2>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
      </div>

      {step === "map" ? (
        <>
          {!needDetails && withPlace.length > 0 && (
            <div className="chips" role="group" aria-label="Saved addresses">
              {withPlace.map((a) => (
                <button key={a.id} aria-pressed={addresses.chosen?.id === a.id} onClick={() => (addresses.choose(a.id), onClose())}>{a.label}</button>
              ))}
            </div>
          )}
          {config.placeSearch && <PlaceSearch near={location ?? stores[0]?.coordinates} onPick={(to) => setTarget({ location: to })} />}
          <div className="pick">
            <Suspense fallback={<div className="map"><p className="map-failed">Opening the map…</p></div>}>
              <PickMap tileUrl={config.tileUrl} stores={stores} radiusKm={config.radiusKm} start={from?.location} target={target} onMove={move} />
            </Suspense>
            <button className="locate" onClick={useMine} disabled={locating}>{locating ? "Finding you…" : "Use my location"}</button>
          </div>
          {error && <p className="alert" role="alert">{error}</p>}
          {!location ? (
            <p className="hint">Move the map until the pin is on your door. We deliver inside the green circles.</p>
          ) : (
            <div className="found" aria-live="polite">
              <strong>{area === null ? "Finding the address…" : area || "Pin placed. You can type the address next."}</strong>
              {service?.inRange && <small>{km(service.distanceKm)} from {service.store.name}</small>}
              {service?.error && <small>{service.error}</small>}
            </div>
          )}
          {service?.store && !service.inRange && <Unavailable service={service} radiusKm={config.radiusKm} />}
          <button className="big" disabled={!service?.inRange || area === null} onClick={confirmPlace}>
            {service?.store && !service.inRange ? "Service not available" : needDetails ? "Continue" : "Deliver here"}
          </button>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const clean = Object.fromEntries(["name", "house", "area", "phone"].map((k) => [k, draft[k].trim()]));
            addresses.save({ ...draft, ...clean, phone: clean.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, ""), location });
            onClose();
          }}
        >
          <div className="chips" role="group" aria-label="Save as">
            {LABELS.map((l) => <button type="button" key={l} aria-pressed={draft.label === l} onClick={() => setDraft({ ...draft, label: l })}>{l}</button>)}
          </div>
          <label>Flat, house or building<input {...field("house")} autoComplete="address-line1" maxLength={60} required pattern=".*\S.*" autoFocus /></label>
          <label>Street and area<textarea {...field("area")} autoComplete="address-line2" rows={2} maxLength={170} required /></label>
          <button type="button" className="plain start" onClick={() => setStep("map")}>Change on map</button>
          <label>Name<input {...field("name")} autoComplete="name" maxLength={80} required pattern=".*\S.*" /></label>
          <label>
            Mobile number
            <input {...field("phone")} type="tel" autoComplete="tel" maxLength={16} required pattern="(\+?91[\s\-]?|0)?[6-9]\d{4}[\s\-]?\d{5}" title="A 10-digit mobile number" />
            <small>So the rider can call you.</small>
          </label>
          <button className="big">Save address</button>
        </form>
      )}
    </Dialog>
  );
}
