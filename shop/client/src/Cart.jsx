import { useEffect, useRef, useState } from "react";
import { api, randomId, rupees, saved } from "./api";
import { payOnline } from "./payOnline";
import AddressBook, { askForAddress } from "./Address";
import { fullAddress, km } from "./delivery";
import Dialog from "./Dialog";
import PackArt from "./PackArt";
import PayWith, { paidLabel, PracticePayment } from "./PayWith";
import { BuyButton, Price } from "./ProductCard";

const TIPS = [10, 20, 30, 50];
const NOTES = ["Leave it at the door", "Don't ring the bell", "Call when you arrive"];

function Coupons({ list, applied, onApply, onRemove, error }) {
  const [code, setCode] = useState("");
  if (applied) {
    return (
      <div className="choice-row">
        <span><strong>{applied.code}</strong> saves you {rupees(applied.discount)}</span>
        <button className="plain" onClick={onRemove}>Remove</button>
      </div>
    );
  }
  return (
    <>
      <form className="coupon-form" onSubmit={(e) => (e.preventDefault(), onApply(code))}>
        <input aria-label="Coupon code" placeholder="Coupon code" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={20} />
        <button className="add">Apply</button>
      </form>
      {error && <p className="stock-note" role="alert">{error}</p>}
      {list.map((c) => (
        <div className="choice-row" key={c.code}>
          <span>{c.title}<small>{c.code}, on orders from {rupees(c.minimum)}</small></span>
          <button className="plain" onClick={() => onApply(c.code)} aria-label={`Apply ${c.code}`}>Apply</button>
        </div>
      ))}
    </>
  );
}

export default function Cart({ shop, customerId, config, addresses, coupons, service, onLocation, lines, total: itemsTotal, notice, onRefused, onPlaced, onClose }) {
  const { store, products } = shop;
  const [way, setWay] = useState(() => (config.onlinePayment ? saved.read("pay_with", "upi") : "cash"));
  const method = way === "cash" ? "cash" : "online";
  const [note, setNote] = useState("");
  const [tip, setTip] = useState(0);
  const [couponCode, setCouponCode] = useState(null);
  const [coupon, setCoupon] = useState(null); // { code, discount } for the cart as it is now
  const [couponError, setCouponError] = useState(null);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [practice, setPractice] = useState(null); // { order, onDone } while the practice window is open

  const items = lines.map(({ product, qty }) => ({ sku: product.sku, qty }));
  const contents = JSON.stringify([items, itemsTotal]);
  const total = itemsTotal - (coupon?.discount ?? 0) + tip;
  const { chosen } = addresses;

  // One key per version of the order: pressing the button again after a lost
  // connection can't order twice, while any change makes it a new order.
  const key = useRef(null);
  useEffect(() => {
    key.current = randomId();
  }, [contents, way, couponCode, note, tip, JSON.stringify(chosen)]);

  // The shop's server decides what a coupon is worth, again after every change.
  useEffect(() => {
    if (!couponCode || items.length === 0) return setCoupon(null);
    let current = true;
    api("/coupons/check", { method: "POST", body: { storeId: store.id, customerId, code: couponCode, items } }).then(
      (result) => current && (setCoupon(result), setCouponError(null)),
      (err) => current && (setCoupon(null), setCouponCode(null), setCouponError(err.message))
    );
    return () => {
      current = false;
    };
  }, [couponCode, contents]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      let placed = await api("/orders", {
        method: "POST",
        body: {
          storeId: store.id,
          customerId,
          idempotencyKey: key.current,
          paymentMethod: method,
          name: chosen.name,
          address: fullAddress(chosen),
          phone: chosen.phone,
          location: chosen.location,
          note,
          tip,
          couponCode: coupon?.code,
          items,
          expectedTotal: total,
        },
      });
      if (placed.payment) {
        key.current = randomId(); // whatever happens next, this order is settled
        setPaying(true);
        placed = await payOnline({
          api, order: placed, customerId, way, name: chosen.name, phone: chosen.phone,
          practice: config.paymentMode === "practice" && ((order) => new Promise((onDone) => setPractice({ order, onDone }))),
        });
        if (!placed) throw new Error("You closed the payment window, so nothing was ordered. Your cart is still here.");
      }
      setOrder(placed);
      onPlaced();
    } catch (err) {
      setError(err.message);
      if (err.code === "PAYMENT_UNAVAILABLE") key.current = randomId();
      if (err.code === "COUPON_REFUSED") setCouponCode(null);
      if (["CART_CHANGED", "OUT_OF_STOCK", "STORE_CHANGED"].includes(err.code)) await onRefused(err);
    } finally {
      setPaying(false);
      setPractice(null);
      setBusy(false);
    }
  }

  // A modal dialog sits above everything else on the page, Razorpay's window included.
  if (paying) return practice && <PracticePayment {...practice} customerId={customerId} way={way} />;

  const inCart = new Set(items.map((i) => i.sku));
  const extras = [...new Set(lines.flatMap((l) => l.product.goesWith))]
    .map((sku) => products.find((p) => p.sku === sku))
    .filter((p) => p?.available > 0 && !inCart.has(p.sku))
    .slice(0, 3);

  return (
    <Dialog label="My cart" onClose={onClose} className="drawer">
      <div className="drawer-head">
        <h2>{order ? "Order placed" : "My cart"}</h2>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
      </div>

      {order ? (
        <div className="panel placed">
          <p>
            {store.name} has your order.{" "}
            {order.paymentMethod === "online" ? `${paidLabel(order)}: ${rupees(order.total)}.` : `Pay ${rupees(order.total)} in cash when it arrives.`}
          </p>
          <ul>{order.items.map((i) => <li key={i.sku}>{i.qty} × {i.name}</li>)}</ul>
          <a className="big" href={`#/orders/${order.id}`} onClick={onClose}>Follow this order</a>
          <button className="plain" onClick={onClose}>Keep shopping</button>
        </div>
      ) : lines.length === 0 ? (
        <>
          {(error || notice) && <p className="alert" role="alert">{error || notice}</p>}
          <div className="panel placed">
            <p>Your cart is empty.</p>
            <button className="big" onClick={onClose}>Browse products</button>
          </div>
        </>
      ) : (
        <>
          {(error || notice) && <p className="alert" role="alert">{error || notice}</p>}
          <ul className="panel lines">
            {lines.map(({ product, qty }) => (
              <li key={product.sku}>
                <span className="thumb"><PackArt pack={product.pack} /></span>
                <div>
                  <strong>{product.name}</strong>
                  <small>{product.size}{product.surge && `, up to ${product.maxPerOrder} per order`}</small>
                  <b>{rupees(product.unitPrice * qty)}</b>
                </div>
                <BuyButton product={product} shop={shop} />
              </li>
            ))}
          </ul>

          {extras.length > 0 && (
            <section className="panel">
              <h3>Often bought with these</h3>
              <ul className="extras">
                {extras.map((p) => (
                  <li key={p.sku}>
                    <span className="thumb"><PackArt pack={p.pack} /></span>
                    <span>{p.name}<small>{p.size}</small></span>
                    <Price product={p} />
                    <BuyButton product={p} shop={shop} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel">
            <h3>Coupons</h3>
            <Coupons
              list={coupons}
              applied={coupon}
              error={couponError}
              onApply={(code) => (setCouponError(null), setCouponCode(code))}
              onRemove={() => setCouponCode(null)}
            />
          </section>

          <section className="panel">
            <h3>Bill details</h3>
            <dl>
              <div><dt>Items total</dt><dd>{rupees(itemsTotal)}</dd></div>
              {coupon && <div><dt>Coupon {coupon.code}</dt><dd>−{rupees(coupon.discount)}</dd></div>}
              <div><dt>Delivery</dt><dd>Free</dd></div>
              {tip > 0 && <div><dt>Tip for the rider</dt><dd>{rupees(tip)}</dd></div>}
              <div className="sum"><dt>To pay</dt><dd>{rupees(total)}</dd></div>
            </dl>
          </section>

          <section className="panel">
            <h3>Deliver to</h3>
            <AddressBook addresses={addresses} onOpen={onLocation} choosable />
            {chosen && <small>Arrives in about {service.etaMinutes} minutes, from {store.name}, {km(service.distanceKm)} away</small>}
          </section>

          <section className="panel">
            <h3>Delivery instructions</h3>
            <div className="chips" role="group" aria-label="Delivery instructions">
              {NOTES.map((n) => <button key={n} aria-pressed={note === n} onClick={() => setNote(note === n ? "" : n)}>{n}</button>)}
            </div>
          </section>

          <section className="panel">
            <h3>Tip your rider</h3>
            <div className="chips" role="group" aria-label="Tip your rider">
              {TIPS.map((n) => <button key={n} aria-pressed={tip === n} onClick={() => setTip(tip === n ? 0 : n)}>{rupees(n)}</button>)}
            </div>
          </section>

          <PayWith value={way} config={config} onChange={(id) => (setWay(id), saved.write("pay_with", id))} />

          <div className="pay-bar">
            <button
              className="big"
              disabled={chosen && (busy || !service.current || (couponCode && !coupon))}
              onClick={chosen ? submit : () => askForAddress(addresses.place, onLocation)}
            >
              {busy ? "Placing order…" : !chosen ? "Add your address to continue" : method === "online" ? `Pay ${rupees(total)}` : `Place order for ${rupees(total)}`}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
