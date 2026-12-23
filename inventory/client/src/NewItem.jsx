import { useState } from "react";
import { api, capitalize, randomId } from "./api";
import Dialog, { Head } from "./Dialog";

/** One new product, with its first stock. For several, "Add many items" takes a list. */
export default function NewItem({ store, categories, onChanged, onClose }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [batchId] = useState(randomId);

  async function submit(e) {
    e.preventDefault();
    const { units, perishable, unitPrice, ...rest } = Object.fromEntries(new FormData(e.currentTarget));
    const product = { ...rest, unitPrice: Number(unitPrice), perishable: perishable === "on" };
    setBusy(true);
    setError(null);
    try {
      if (Number(units) > 0) await api("/stock/receive", { method: "POST", body: { storeId: store._id, batchId, lines: [{ product, units: Number(units) }] } });
      else await api("/products", { method: "POST", body: product });
      await onChanged();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog label="New product" onClose={onClose}>
      <Head title="New product" onClose={onClose}>It shows up in Jhatpat as soon as a store has some.</Head>
      <form onSubmit={submit}>
        <label>Name<input name="name" maxLength={80} required autoFocus /></label>
        <div className="pair">
          <label>Size<input name="size" placeholder="500 ml" maxLength={30} /></label>
          <label>Price (₹)<input name="unitPrice" type="number" inputMode="numeric" min="1" step="1" required /></label>
        </div>
        <div className="pair">
          <label>Kind<select name="category">{categories.map((c) => <option key={c} value={c}>{capitalize(c)}</option>)}</select></label>
          <label>Aisle in Jhatpat<input name="subCategory" placeholder="Cold drinks" required maxLength={40} /></label>
        </div>
        <label>How many are at {store.name}?<input name="units" type="number" inputMode="numeric" min="0" step="1" defaultValue="0" required /></label>
        <label className="check"><input type="checkbox" name="perishable" /> Goes bad quickly</label>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Add product</button>
      </form>
    </Dialog>
  );
}
