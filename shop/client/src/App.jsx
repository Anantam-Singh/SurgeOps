import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, capitalize, randomId, rupees, saved } from "./api";
import { backInStock } from "./sorting";
import { productHref } from "./ProductCard";
import { Home, Aisle, Product, Saved, aisleOf } from "./Shop";
import { SearchBox, SearchPage, searchHref } from "./Search";
import AddressBook from "./Address";
import Cart from "./Cart";
import Orders, { OrderPage } from "./Orders";
import Profile, { useProfile } from "./Profile";
import LocationDialog, { Unavailable } from "./Location";
import { useAddresses, useService } from "./delivery";

const REFRESH_MS = 8000;

function getCustomerId() {
  const id = saved.read("customer", null) ?? randomId();
  saved.write("customer", id);
  return id;
}

/**
 * The part of the address after # decides the page, so the browser's back
 * button works: #/aisle/Water, #/product/BVG-COLA-500, #/search/milk/snacks,
 * #/orders, #/orders/<id>, #/profile, #/saved.
 */
function readPage() {
  const [, page = "", value = "", more = ""] = window.location.hash.split("/");
  try {
    return { page, value: decodeURIComponent(value), more: decodeURIComponent(more) };
  } catch {
    return { page: "", value: "", more: "" };
  }
}

function usePage() {
  const [page, setPage] = useState(readPage);
  useEffect(() => {
    const change = () => {
      setPage(readPage());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  /** Changes the address without adding a step to the back button. */
  const replace = (hash) => {
    window.history.replaceState(null, "", hash);
    setPage(readPage());
  };
  return { ...page, replace };
}

/** Shown before the shopper has said where they are. */
function AskLocation({ stores, addresses, onLocation }) {
  return (
    <section className="ask stack">
      <h1>Where should we deliver?</h1>
      <p>Your order comes from the warehouse closest to you, so tell us where you are to see what's in stock.</p>
      <button className="big" onClick={() => onLocation({})}>Set my location</button>
      {addresses.list.length > 0 && <AddressBook addresses={addresses} onOpen={onLocation} choosable />}
      <h2>We deliver around</h2>
      <div className="chips">
        {stores.map((s) => <button key={s.id} onClick={() => onLocation({ goTo: s.coordinates })}>{s.name.replace(/ Hub$/, "")}</button>)}
      </div>
    </section>
  );
}

/** "You can buy up to 3 of each, and prices are 10% higher until it calms down." */
function surgeTerms(surge, products) {
  const rule = products.find((p) => p.category === surge.category)?.surge;
  if (!rule) return "";
  const limit = `You can buy up to ${rule.limit} of each`;
  return rule.priceUpPct ? `${limit}, and prices are ${rule.priceUpPct}% higher until it calms down.` : `${limit}. Prices haven't changed.`;
}

export default function App() {
  const [customerId] = useState(getCustomerId);
  const { page, value, more, replace } = usePage();
  const [config, setConfig] = useState(null);
  const [stores, setStores] = useState([]);
  const [catalog, setCatalog] = useState(null); // { storeId, products, surges }
  const [cart, setCart] = useState(() => saved.read("cart", {})); // { sku: qty }
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null); // why the cart changed by itself
  const [cartOpen, setCartOpen] = useState(false);
  const [locating, setLocating] = useState(null); // what the address dialog was opened for
  const [orders, setOrders] = useState(null);
  const [coupons, setCoupons] = useState([]);
  const [wishlist, setWishlist] = useState(() => saved.read("wishlist", []));
  const [waiting, setWaiting] = useState(() => saved.read("waiting", {})); // sold-out products to look out for, { sku: storeId }
  const [back, setBack] = useState([]);
  const addresses = useAddresses();
  const profile = useProfile(addresses);

  // The nearest warehouse sells to this place, if it is close enough.
  const service = useService(addresses.place?.location, { keep: true });
  const store = service?.inRange ? service.store : null;
  const storeId = store?.id ?? "";
  const wantedStore = useRef(storeId);
  wantedStore.current = storeId;

  useEffect(() => saved.write("cart", cart), [cart]);
  useEffect(() => saved.write("wishlist", wishlist), [wishlist]);
  useEffect(() => saved.write("waiting", waiting), [waiting]);

  const load = useCallback(async () => {
    try {
      if (!config) {
        const [list, offers, settings] = await Promise.all([api("/stores"), api("/coupons"), api("/config")]);
        setStores(list);
        setCoupons(offers);
        setConfig(settings);
      }
      const id = wantedStore.current;
      if (id) {
        const next = await api(`/catalog?storeId=${id}`);
        if (wantedStore.current !== id) return; // moved to another warehouse meanwhile
        setCatalog({ storeId: id, ...next });
      }
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [config]);

  useEffect(() => {
    load();
    const timer = setInterval(() => !document.hidden && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, storeId]);

  const loadOrders = useCallback(
    () => api(`/orders?customerId=${customerId}`).then(setOrders, (err) => setError(err.message)),
    [customerId]
  );
  // Often enough on the orders page to follow a delivery; elsewhere once is plenty.
  useEffect(() => {
    loadOrders();
    if (page !== "orders") return;
    const timer = setInterval(() => !document.hidden && loadOrders(), 5000);
    return () => clearInterval(timer);
  }, [loadOrders, page]);

  const ready = Boolean(storeId) && catalog?.storeId === storeId;
  const products = ready ? catalog.products : [];
  const surges = ready ? catalog.surges : [];
  const setQty = (sku, qty) => {
    setNotice(null);
    setCart(({ [sku]: _, ...rest }) => (qty > 0 ? { ...rest, [sku]: qty } : rest));
  };

  useEffect(() => {
    if (!ready) return;
    const found = backInStock(waiting, storeId, products);
    if (!found.back.length) return;
    setBack((list) => [...list.filter((p) => !found.back.some((b) => b.sku === p.sku)), ...found.back]);
    setWaiting(found.still);
  }, [catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  // Limits and stock change while people shop: lower the cart to what is
  // allowed now, and say so.
  useEffect(() => {
    if (!ready) return;
    const messages = [];
    const next = {};
    for (const [sku, qty] of Object.entries(cart)) {
      const p = products.find((x) => x.sku === sku);
      const allowed = Math.min(qty, p?.maxPerOrder ?? 0);
      if (allowed > 0) next[sku] = allowed;
      if (allowed < qty) {
        messages.push(
          allowed === 0 ? `${p?.name ?? "An item"} sold out and was removed.` : `${p.name} is now limited to ${allowed}, so your cart was lowered.`
        );
      }
    }
    if (messages.length) {
      setCart(() => next);
      setNotice(messages.join(" "));
    }
  }, [catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = products.filter((p) => cart[p.sku]).map((product) => ({ product, qty: cart[product.sku] }));
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const total = lines.reduce((sum, l) => sum + l.qty * l.product.unitPrice, 0);

  const aisles = useMemo(() => {
    const byAisle = new Map();
    for (const p of products) byAisle.set(aisleOf(p), [...(byAisle.get(aisleOf(p)) ?? []), p]);
    return [...byAisle];
  }, [products]);

  function toggleSaved(sku) {
    setWishlist((list) => (list.includes(sku) ? list.filter((s) => s !== sku) : [...list, sku]));
  }

  const toggleWaiting = (sku) => setWaiting(({ [sku]: at, ...rest }) => (at === storeId ? rest : { ...rest, [sku]: storeId }));

  /** Puts a past order's items in the cart, as far as this store has them now. */
  function reorder(order) {
    if (!ready) return setLocating({});
    const missing = [];
    const next = { ...cart };
    for (const { sku, qty, name } of order.items) {
      const allowed = Math.min((cart[sku] ?? 0) + qty, products.find((p) => p.sku === sku)?.maxPerOrder ?? 0);
      if (allowed > 0) next[sku] = allowed;
      if (allowed < qty) missing.push(allowed ? `only ${allowed} of ${name}` : `no ${name}`);
    }
    setCart(() => next);
    setNotice(missing.length ? `${store.name} has ${missing.join(", ")} right now.` : null);
    setCartOpen(true);
  }

  const shop = { store, products, aisles, cart, setQty, wishlist, toggleSaved, reorder, isWaiting: (sku) => waiting[sku] === storeId, toggleWaiting };
  const query = page === "search" ? value : "";
  const setQuery = (text) => (page === "search" ? replace(searchHref(text, more)) : (window.location.hash = searchHref(text)));
  const offers = coupons.filter((c) => !c.firstOrderOnly || !orders?.some((o) => o.status === "placed"));
  const boughtBefore = [...new Set((orders ?? []).flatMap((o) => o.items.map((i) => i.sku)))];

  return (
    <>
      <header>
        <div className="wrap">
          <a className="logo" href="#/">jhatpat</a>
          <button className="deliver-to" onClick={() => setLocating({})}>
            <span>{store ? `About ${service.etaMinutes} min from ${store.name}` : "Deliver to"}</span>
            <strong>{addresses.chosen ? `${addresses.chosen.label}, ` : ""}{addresses.place?.area ?? "Set your location"}</strong>
          </button>
          <SearchBox query={query} onQuery={setQuery} onOpen={() => page !== "search" && (window.location.hash = searchHref(""))} />
          <a className="head-link wide-only" href="#/saved">Saved</a>
          <a className="head-link" href="#/orders">Orders</a>
          <a className="head-link person" href="#/profile" aria-label="Profile">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 20.5c1-4 4-6 8-6s7 2 8 6" /></svg>
          </a>
          <button className="cart-button" onClick={() => setCartOpen(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h3l3 12h10l3-9H6" /><circle cx="9" cy="20" r="1.5" /><circle cx="17" cy="20" r="1.5" /></svg>
            {count ? <span>{count} {count === 1 ? "item" : "items"} <br />{rupees(total)}</span> : <span>My cart</span>}
          </button>
        </div>
      </header>

      <main className="wrap">
        {error && <p className="alert" role="alert">{error}</p>}
        {notice && !cartOpen && <p className="alert" role="status">{notice}</p>}
        {back.length > 0 && (
          <p className="good" role="status">
            <span>Back in stock: {back.map((p, i) => <span key={p.sku}>{i > 0 && ", "}<a className="link" href={productHref(p.sku)}>{p.name}</a></span>)}</span>
            <button className="plain" onClick={() => setBack([])}>Close</button>
          </p>
        )}
        {["", "aisle", "search", "product"].includes(page) && surges.map((s) => (
          <p className="rush" key={s.category}>
            <strong>{capitalize(s.category)} {s.category.endsWith("s") ? "are" : "is"} selling fast at {store?.name}.</strong> {surgeTerms(s, products)}
          </p>
        ))}
        {page === "orders" ? (
          value ? (
            <OrderPage key={value} id={value} orders={orders} shop={shop} stores={stores} config={config ?? {}} customerId={customerId} reload={() => Promise.all([loadOrders(), load()])} />
          ) : (
            <Orders orders={orders} shop={shop} />
          )
        ) : page === "profile" ? (
          <Profile profile={profile} addresses={addresses} orders={orders} shop={shop} coupons={offers} boughtBefore={boughtBefore} onLocation={setLocating} />
        ) : !addresses.place ? (
          config && <AskLocation stores={stores} addresses={addresses} onLocation={setLocating} />
        ) : service?.store && !service.inRange ? (
          <section className="ask stack">
            <h1>Service not available</h1>
            <p>{addresses.place.area}</p>
            <Unavailable service={service} radiusKm={config?.radiusKm ?? 5} />
            <button className="big" onClick={() => setLocating({})}>Choose another location</button>
          </section>
        ) : !ready ? (
          !error && <p>{service?.error ?? "Checking the shelves near you…"}</p>
        ) : page === "search" ? (
          <SearchPage query={value} category={more} shop={shop} boughtBefore={boughtBefore} />
        ) : page === "aisle" ? (
          <Aisle name={value} shop={shop} />
        ) : page === "product" ? (
          <Product sku={value} shop={shop} />
        ) : page === "saved" ? (
          <Saved shop={shop} />
        ) : (
          <Home shop={shop} boughtBefore={boughtBefore} />
        )}
      </main>

      {cartOpen && store && config && (
        <Cart
          shop={shop}
          customerId={customerId}
          config={config}
          addresses={addresses}
          coupons={offers}
          service={service}
          onLocation={setLocating}
          lines={lines}
          total={total}
          notice={notice}
          onRefused={load}
          onPlaced={() => (setNotice(null), setCart(() => ({})), load(), loadOrders())}
          onClose={() => setCartOpen(false)}
        />
      )}
      {locating && config && (
        <LocationDialog request={locating} config={config} stores={stores} addresses={addresses} profile={profile} onClose={() => setLocating(null)} />
      )}
    </>
  );
}
