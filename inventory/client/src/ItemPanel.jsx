import { useState } from "react";
import { api, rupees, useLive } from "./api";
import Dialog, { Head } from "./Dialog";
import { ChangeList } from "./History";

const ACTIONS = {
  received: { tab: "Came in", label: "How many came in?", button: "Add to stock", done: "Added." },
  written_off: { tab: "Damaged or lost", label: "How many are damaged, expired or lost?", button: "Take off stock", done: "Taken off." },
  counted: { tab: "I counted", label: "How many are there now?", button: "Save count", done: "Count saved." },
};

/** One item at one store: a bigger change with a reason, its price, and what happened to it. */
export default function ItemPanel({ store, shelf, isOwner, onChanged, onClose }) {
  const { product, onHand } = shelf;
  const [action, setAction] = useState("received");
  const [message, setMessage] = useState(null); // { bad, text }
  const [busy, setBusy] = useState(false);
  const { data: movements, reload } = useLive(`/movements?storeId=${store._id}&sku=${product.sku}&limit=10`);
  const copy = ACTIONS[action];

  async function run(request, done) {
    setBusy(true);
    setMessage(null);
    try {
      await request();
      setMessage({ text: done });
      await Promise.all([onChanged(), reload()]);
      return true;
    } catch (err) {
      setMessage({ bad: true, text: err.message });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveStock(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { units, note } = Object.fromEntries(new FormData(form));
    if (await run(() => api("/stock/adjust", { method: "POST", body: { storeId: store._id, sku: product.sku, action, units: Number(units), note } }), copy.done)) form.reset();
  }

  function savePrice(e) {
    e.preventDefault();
    const unitPrice = Number(new FormData(e.currentTarget).get("unitPrice"));
    run(() => api(`/products/${product.sku}/price`, { method: "PATCH", body: { unitPrice } }), `The price is now ${rupees(unitPrice)} in every store.`);
  }

  return (
    <Dialog label={product.name} onClose={onClose}>
      <Head title={product.name} onClose={onClose}>{product.size}, {store.name}</Head>
      <p className="level"><strong>{onHand}</strong> in stock</p>
      <div className="chips" role="group" aria-label="What happened">
        {Object.entries(ACTIONS).map(([key, a]) => <button key={key} aria-pressed={action === key} onClick={() => setAction(key)}>{a.tab}</button>)}
      </div>
      <form onSubmit={saveStock}>
        <label>{copy.label}<input name="units" type="number" inputMode="numeric" min={action === "counted" ? 0 : 1} step="1" required /></label>
        <label>Note, if you like<input name="note" maxLength={200} /></label>
        <button className="primary" disabled={busy}>{copy.button}</button>
      </form>
      {message && <p className={`notice ${message.bad ? "bad" : ""}`} role="status">{message.text}</p>}
      {isOwner && (
        <form className="inline" onSubmit={savePrice}>
          <label>Price in every store (₹)<input name="unitPrice" type="number" min="1" step="1" defaultValue={product.unitPrice} required /></label>
          <button disabled={busy}>Save price</button>
        </form>
      )}
      <h3>What happened lately</h3>
      <ChangeList movements={movements} />
    </Dialog>
  );
}
