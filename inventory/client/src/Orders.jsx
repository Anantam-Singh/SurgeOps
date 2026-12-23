import { useState } from "react";
import { api, plural, rupees, useLive, when } from "./api";
import PackArt from "./PackArt";

const COLUMNS = [
  { stage: "received", title: "New", next: "packing", button: "Start packing", empty: "No new orders" },
  { stage: "packing", title: "Packing", next: "on_the_way", button: "Give to rider", empty: "Nothing being packed" },
  { stage: "on_the_way", title: "On the way", next: "delivered", button: "Mark delivered", empty: "Nothing on the road" },
];
const mapLink = ([lng, lat]) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

const clock = (at) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** The time the shopper was given. Red once it has passed. */
function Due({ order }) {
  if (!order.etaMinutes || order.stage === "delivered") return null;
  const due = new Date(order.placedAt).getTime() + order.etaMinutes * 60 * 1000;
  return <p className={Date.now() > due ? "due late" : "due"}>{Date.now() > due ? "Late, was due" : "Due"} {clock(due)}</p>;
}

function money({ payment, stage, total }) {
  if (payment?.refund) return payment.refund === "sent" ? `${rupees(total)} refunded` : `${rupees(total)} refund on its way`;
  if (stage === "cancelled") return "Nothing to pay";
  if (payment?.method === "online") {
    const way = { upi: " with UPI", card: " by card", netbanking: " by netbanking", wallet: " with a wallet" }[payment.paidWith] ?? "";
    return `${rupees(total)} already paid${way}${payment.providerOrderId?.startsWith("practice_") ? " (practice)" : ""}`;
  }
  return stage === "delivered" ? `${rupees(total)} in cash` : `Collect ${rupees(total)} in cash`;
}

function OrderCard({ order, column, packs, storeName, onMove, busy }) {
  const [ticked, setTicked] = useState([]);
  const packing = order.stage === "packing";
  const { customer } = order;
  const toggle = (sku) => setTicked((list) => (list.includes(sku) ? list.filter((s) => s !== sku) : [...list, sku]));
  return (
    <li className="order">
      <div className="order-top"><strong>{customer.name}</strong><time>{when(order.placedAt)}</time></div>
      {storeName && <small>{storeName}</small>}
      <Due order={order} />
      <ul className="picks">
        {order.items.map((i) => {
          const row = <><span className="thumb"><PackArt pack={packs.get(i.sku)} /></span><b>{i.qty}</b><span>{i.name}<small>{i.size}</small></span></>;
          return <li key={i.sku}>{packing ? <label className={ticked.includes(i.sku) ? "ticked" : ""}><input type="checkbox" checked={ticked.includes(i.sku)} onChange={() => toggle(i.sku)} />{row}</label> : <div>{row}</div>}</li>;
        })}
      </ul>
      <p className="pay">{money(order)}{order.tip > 0 && <small>{rupees(order.tip)} of it is the rider's tip</small>}</p>
      <address>
        {customer.address}
        {order.note && <strong>{order.note}</strong>}
        {(customer.phone || customer.location) && (
          <span className="actions">
            {customer.phone && <a href={`tel:+91${customer.phone}`}>Call {customer.phone}</a>}
            {customer.location && <a href={mapLink(customer.location)} target="_blank" rel="noreferrer">Open map</a>}
          </span>
        )}
      </address>
      {column && <button className="primary" disabled={busy} onClick={() => onMove(order, column.next)} aria-label={`${column.button}: order for ${customer.name}`}>{column.button}</button>}
    </li>
  );
}

/** Orders from Jhatpat, moved left to right. Shoppers see each step in their app. */
export default function Orders({ store, board, onMoved }) {
  const [past, setPast] = useState(false);
  const [tab, setTab] = useState("received"); // which column a phone shows
  const query = new URLSearchParams({ ...(!past && { open: "1" }), ...(store && { storeId: store._id }) });
  const { data: orders, error, reload } = useLive(`/orders?${query}`);
  const [moving, setMoving] = useState(null);
  const [refused, setRefused] = useState(null);
  const packs = new Map(board.products.map((p) => [p.sku, p.pack]));
  const nameOf = (id) => (store ? null : board.stores.find((s) => s._id === id)?.name);

  async function move(order, stage) {
    setMoving(order._id);
    setRefused(null);
    await api(`/orders/${order._id}/stage`, { method: "POST", body: { stage } }).catch((err) => setRefused(err.message));
    await Promise.all([reload(), onMoved()]);
    setMoving(null);
  }
  const cards = (list, column) => list.map((o) => <OrderCard key={o._id} order={o} column={column} packs={packs} storeName={nameOf(o.storeId)} onMove={move} busy={moving === o._id} />);

  return (
    <>
      <div className="lead">
        <h1>{past ? "Past orders" : "Orders from Jhatpat"}</h1>
        <button onClick={() => setPast(!past)}>{past ? "Back to open orders" : "Past orders"}</button>
      </div>
      {(refused || error) && <p className="notice bad" role="alert">{refused || error}</p>}
      {!orders ? (
        !error && <p className="muted">Loading orders…</p>
      ) : past ? (
        <>
          {orders.length === 0 && <p className="empty">No past orders yet.</p>}
          <ul className="past">
            {orders.map((o) => (
              <li key={o._id}>
                <strong className={o.stage === "cancelled" ? "bad" : ""}>{o.stage === "cancelled" ? "Cancelled" : "Delivered"}</strong>
                <span>{o.customer.name}<small>{o.items.map((i) => `${i.qty} ${i.name}`).join(", ")}</small>{o.feedback && <small className={o.feedback.rating <= 2 ? "bad" : ""}>Rated {o.feedback.rating} out of 5{o.feedback.comment && `: ${o.feedback.comment}`}</small>}</span>
                <span className="n">{money(o)}<small>{when(o.placedAt)}{nameOf(o.storeId) && `, ${nameOf(o.storeId)}`}</small></span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="chips phone-only" role="group" aria-label="Which orders">
            {COLUMNS.map((c) => <button key={c.stage} aria-pressed={tab === c.stage} onClick={() => setTab(c.stage)}>{c.title} {orders.filter((o) => o.stage === c.stage).length}</button>)}
          </div>
          <div className="columns">
            {COLUMNS.map((c) => {
              // Oldest first: whoever ordered first is served first.
              const list = orders.filter((o) => o.stage === c.stage).reverse();
              return (
                <section key={c.stage} className={tab === c.stage ? "" : "not-on-phone"} aria-label={c.title}>
                  <h2>{c.title} <small>{list.length ? plural(list.length, "order") : ""}</small></h2>
                  {list.length === 0 && <p className="muted">{c.empty}</p>}
                  <ul>{cards(list, c)}</ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
