import { Suspense, lazy, useState } from "react";
import { api, rupees } from "./api";
import Feedback from "./Feedback";
import PackArt from "./PackArt";
import { paidLabel } from "./PayWith";

const ShowMap = lazy(() => import("./Map").then((m) => ({ default: m.ShowMap })));

const STAGES = [["received", "Order received"], ["packing", "Packing"], ["on_the_way", "On the way"], ["delivered", "Delivered"]];
const titleOf = (order) => (order.stage === "cancelled" ? "Cancelled" : STAGES.find(([key]) => key === order.stage)[1]);
const isActive = (order) => !["cancelled", "delivered"].includes(order.stage);
const time = (at) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const day = (at) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const month = (at) => new Date(at).toLocaleString("en-IN", { month: "long", year: "numeric" });

/** "Expected by 12:55 pm", from the estimate given when it was ordered. */
function Expected({ order }) {
  if (!isActive(order) || !order.etaMinutes) return null;
  const due = new Date(order.placedAt).getTime() + order.etaMinutes * 60 * 1000;
  return <p className="size">{Date.now() <= due ? `Expected by about ${time(due)}` : `Taking longer than expected. It was due at about ${time(due)}.`}</p>;
}

/** Moved on by the store's staff in Stockroom, not by a timer. */
function Progress({ order }) {
  const now = STAGES.findIndex(([key]) => key === order.stage);
  return (
    <ol className="progress" aria-label="Order progress">
      {STAGES.map(([key, label], i) => {
        const at = key === "received" ? order.placedAt : order.stageTimes?.[key];
        return (
          <li key={key} className={i <= now ? "done" : ""} aria-current={i === now ? "step" : undefined}>
            {label}
            <small>{at ? time(at) : ""}</small>
          </li>
        );
      })}
    </ol>
  );
}

function Card({ order, shop }) {
  const packOf = (sku) => shop.products.find((p) => p.sku === sku)?.pack;
  const units = order.items.reduce((n, i) => n + i.qty, 0);
  return (
    <li className="card order-card">
      <a href={`#/orders/${order.id}`}>
        <span className="order-head"><strong className={order.stage}>{titleOf(order)}</strong><b>{rupees(order.total)}</b></span>
        <span className="thumbs">
          {order.items.slice(0, 5).map((i) => <span className="thumb" key={i.sku}>{packOf(i.sku) && <PackArt pack={packOf(i.sku)} />}</span>)}
          {order.items.length > 5 && <span className="thumb">+{order.items.length - 5}</span>}
        </span>
        <span>{order.items.map((i) => i.name).join(", ")}</span>
        <small>{units} {units === 1 ? "item" : "items"}, {day(order.placedAt)}</small>
      </a>
      {isActive(order) && <Progress order={order} />}
      <div className="order-actions">
        <a className="add" href={`#/orders/${order.id}`}>{isActive(order) ? "Follow order" : "View details"}</a>
        <button className="plain" onClick={() => shop.reorder(order)}>Order again</button>
      </div>
    </li>
  );
}

const FILTERS = [["all", "All", () => true], ["active", "In progress", isActive], ["delivered", "Delivered", (o) => o.stage === "delivered"], ["cancelled", "Cancelled", (o) => o.stage === "cancelled"]];

export default function Orders({ orders, shop }) {
  const [filter, setFilter] = useState("all");
  const shown = orders?.filter(FILTERS.find(([key]) => key === filter)[2]) ?? [];
  const months = Map.groupBy ? [...Map.groupBy(shown, (o) => month(o.placedAt))] : [["", shown]];
  return (
    <section className="orders">
      <h1>My orders</h1>
      {!orders && <p className="hint">Loading your orders…</p>}
      {orders?.length === 0 && <p className="hint">You haven't ordered yet. <a className="link" href="#/">Start shopping</a></p>}
      {orders?.length > 0 && (
        <div className="chips scroll" role="group" aria-label="Which orders">
          {FILTERS.map(([key, label, test]) => (
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} {orders.filter(test).length}</button>
          ))}
        </div>
      )}
      {orders?.length > 0 && shown.length === 0 && <p className="hint">No orders here.</p>}
      {months.map(([name, list]) => (
        <section key={name}>
          <h2>{name}</h2>
          <ul>{list.map((o) => <Card key={o.id} order={o} shop={shop} />)}</ul>
        </section>
      ))}
    </section>
  );
}

export function OrderPage({ id, orders, shop, stores, config, customerId, reload }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(null);
  const order = orders?.find((o) => o.id === id);
  if (!order) return <p className="hint">{orders ? "This order isn't in this browser's history." : "Loading your order…"} <a className="link" href="#/orders">All orders</a></p>;

  const packOf = (sku) => shop.products.find((p) => p.sku === sku)?.pack;
  const itemsTotal = order.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const store = stores.find((s) => s.id === order.storeId);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await api(`/orders/${order.id}/cancel`, { method: "POST", body: { customerId } });
    } catch (err) {
      setError(err.message);
    }
    await reload();
    setBusy(false);
    setAsking(false);
  }

  return (
    <div className="order-page">
      <section className="stack">
        <a className="link" href="#/orders">All orders</a>
        <div>
          <h1>{titleOf(order)}</h1>
          <p className="size">Placed {day(order.placedAt)}{store && ` at ${store.name}`}</p>
          <Expected order={order} />
        </div>
        {isActive(order) && <Progress order={order} />}
        {order.refund && (
          <p className="alert">{order.practice ? "This was a practice payment, so there is no money to send back." : order.refund === "sent" ? `${rupees(order.total)} is on its way back to you. Banks take 5 to 7 working days.` : `We're sending back ${rupees(order.total)}.`}</p>
        )}
        <ul className="card order-items">
          {order.items.map((i) => (
            <li key={i.sku}>
              <span className="thumb">{packOf(i.sku) && <PackArt pack={packOf(i.sku)} />}</span>
              <span>{i.name}<small>{i.size}</small></span>
              <span>{i.qty} × {rupees(i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="order-actions">
          <button className="add" onClick={() => shop.reorder(order)}>Order again</button>
          {order.stage === "received" &&
            (asking ? (
              <>
                <button className="danger" disabled={busy} onClick={cancel}>{busy ? "Cancelling…" : "Yes, cancel it"}</button>
                <button className="plain" onClick={() => setAsking(false)}>Keep it</button>
              </>
            ) : (
              <button className="plain" onClick={() => setAsking(true)}>Cancel order</button>
            ))}
        </div>
        {order.stage === "delivered" && <Feedback order={order} customerId={customerId} onSent={reload} />}
      </section>
      <aside className="stack">
        <section className="card">
          <h2>Delivery</h2>
          {order.location && (
            <Suspense fallback={<div className="map" />}><ShowMap tileUrl={config.tileUrl} home={order.location} store={store?.coordinates} /></Suspense>
          )}
          <p>{order.address}</p>
          {order.note && <p className="size">{order.note}</p>}
        </section>
        <section className="card">
          <h2>Bill</h2>
          <dl>
            <div><dt>Items total</dt><dd>{rupees(itemsTotal)}</dd></div>
            {order.coupon.discount > 0 && <div><dt>Coupon {order.coupon.code}</dt><dd>−{rupees(order.coupon.discount)}</dd></div>}
            <div><dt>Delivery</dt><dd>Free</dd></div>
            {order.tip > 0 && <div><dt>Tip for the rider</dt><dd>{rupees(order.tip)}</dd></div>}
            <div className="sum"><dt>{order.paymentMethod === "online" ? paidLabel(order) : "Cash on delivery"}</dt><dd>{rupees(order.total)}</dd></div>
          </dl>
          <p className="size">Order {order.id.slice(-8).toUpperCase()}</p>
          <button className="plain" onClick={() => window.print()}>Print or save this bill</button>
        </section>
      </aside>
    </div>
  );
}
