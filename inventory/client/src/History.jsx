import { useLive, when } from "./api";

const TYPES = {
  opening: "Starting stock", sale: "Sold on Jhatpat", sale_cancelled: "Order cancelled", received: "Came in", written_off: "Taken off",
  counted: "Count corrected", transfer_in: "From another store", transfer_out: "Sent to another store",
};
const signed = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/** Every change in stock, newest first. */
export default function History({ store, board }) {
  const { data: movements, error } = useLive(`/movements?storeId=${store?._id ?? ""}`);
  const names = new Map(board.products.map((p) => [p.sku, p.name]));
  const stores = new Map(board.stores.map((s) => [s._id, s.name]));
  return (
    <>
      <h1>{store ? `What changed at ${store.name}` : "What changed"}</h1>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <ChangeList movements={movements} title={(m) => <strong>{names.get(m.sku) ?? m.sku}</strong>} detail={(m) => !store && stores.get(m.storeId)} />
      {movements?.length === 0 && <p className="empty">Nothing has changed yet.</p>}
    </>
  );
}

export function ChangeList({ movements, title, detail }) {
  return (
    <ul className="changes">
      {movements?.map((m) => (
        <li key={m._id}>
          <span>{title?.(m)}<span>{[TYPES[m.type], detail?.(m), m.by && `by ${m.by}`].filter(Boolean).join(", ")}</span>{m.note && <small>{m.note}</small>}</span>
          <b className={m.delta < 0 ? "minus" : "plus"}>{signed(m.delta)}</b>
          <span className="n">{m.balance} left<small>{when(m.at)}</small></span>
        </li>
      ))}
    </ul>
  );
}
