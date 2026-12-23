import { useMemo, useState } from "react";
import { api, capitalize, plural, rupees } from "./api";
import { ordersOf, shelvesOf } from "./levels";
import { useSteps } from "./useSteps";
import PackArt from "./PackArt";
import ItemPanel from "./ItemPanel";
import AddMany from "./AddMany";
import NewItem from "./NewItem";

/** The number between − and +. Tap it to type the exact count. */
function Count({ shelf, shown, onTap, onSet }) {
  const [typing, setTyping] = useState(false);
  const { name } = shelf.product;
  function finish(e) {
    const value = e.target.value.trim();
    setTyping(false);
    if (/^\d{1,6}$/.test(value) && Number(value) !== shown) onSet(Number(value));
  }
  return (
    <div className="stepper" role="group" aria-label={`${name}: how many`}>
      <button onClick={() => onTap(-1)} disabled={shown < 1} aria-label={`One less ${name}`}>−</button>
      {typing ? (
        <input
          autoFocus
          type="text"
          inputMode="numeric"
          defaultValue={shown}
          aria-label={`Exact count of ${name}`}
          onFocus={(e) => e.target.select()}
          onBlur={finish}
          onKeyDown={(e) => (e.key === "Enter" ? e.target.blur() : e.key === "Escape" && setTyping(false))}
        />
      ) : (
        <button className="number" onClick={() => setTyping(true)} title="Type the exact number" aria-label={`${shown} in stock. Type the exact number`}>{shown}</button>
      )}
      <button onClick={() => onTap(1)} aria-label={`One more ${name}`}>+</button>
    </div>
  );
}

export default function Stock({ store, board, reload, onOrders }) {
  const isOwner = board.me.role === "owner";
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null); // sku, "many" or "new"
  const [problem, setProblem] = useState(null);
  const { pending, tap, error } = useSteps(store._id, reload);

  const shelves = useMemo(() => shelvesOf(board, store), [board, store]);
  const categories = [...new Set(shelves.map((s) => s.product.category))];
  const low = shelves.filter((s) => s.low);
  const query = search.trim().toLowerCase();
  const visible = shelves.filter(
    (s) =>
      (category === "all" || (category === "low" ? s.low : s.product.category === category)) &&
      (!query || `${s.product.name} ${s.product.subCategory} ${s.sku}`.toLowerCase().includes(query))
  );
  const surges = board.surges.filter((s) => s.storeId === store._id);
  const fresh = ordersOf(board, store, "received");

  async function setExact(sku, units) {
    setProblem(null);
    await api("/stock/adjust", { method: "POST", body: { storeId: store._id, sku, action: "counted", units } }).catch((err) => setProblem(err.message));
    await reload();
  }

  return (
    <>
      <div className="lead">
        <h1>{store.name}</h1>
        <div className="actions">
          <button className="primary" onClick={() => setOpen("many")}>Add many items</button>
          {isOwner && <button onClick={() => setOpen("new")}>New product</button>}
        </div>
      </div>
      {fresh > 0 && <button className="notice link-notice" onClick={onOrders}><strong>{plural(fresh, "new order")}</strong> from Jhatpat to pack. Open orders</button>}
      {surges.map((s) => (
        <p className="notice rush" key={s.category}><strong>{capitalize(s.category)}: selling fast.</strong> {s.currentDemand} sold in the last hour, usually {s.baselineDemand}. Check you have enough.</p>
      ))}
      {(problem || error) && <p className="notice bad" role="alert">{problem || error}</p>}

      <div className="tools">
        <input type="search" placeholder="Find an item" aria-label="Find an item" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="chips" role="group" aria-label="Show">
          <button aria-pressed={category === "all"} onClick={() => setCategory("all")}>All {shelves.length}</button>
          <button aria-pressed={category === "low"} onClick={() => setCategory("low")}>Running low {low.length}</button>
          {categories.map((c) => <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{capitalize(c)}</button>)}
        </div>
      </div>

      <ul className="items">
        {visible.map((s) => {
          const shown = Math.max(0, s.onHand + (pending[s.sku] ?? 0));
          return (
            <li key={s.sku} className={s.low ? "low" : ""}>
              <span className="thumb"><PackArt pack={s.product.pack} /></span>
              <button className="about" onClick={() => setOpen(s.sku)}>
                <strong>{s.product.name}</strong>
                <small>{[s.product.size, rupees(s.product.unitPrice)].filter(Boolean).join(", ")}</small>
                {s.low && <span className="bad">{shown === 0 ? "Out of stock" : "Running low"}</span>}
              </button>
              <Count shelf={s} shown={shown} onTap={(by) => tap(s.sku, by)} onSet={(units) => setExact(s.sku, units)} />
            </li>
          );
        })}
      </ul>
      {visible.length === 0 && <p className="empty">{category === "low" && !query ? "Nothing is running low." : "No items match."}</p>}

      {open === "many" && <AddMany store={store} isOwner={isOwner} shelves={shelves} categories={categories} onChanged={reload} onClose={() => setOpen(null)} />}
      {open === "new" && <NewItem store={store} categories={categories} onChanged={reload} onClose={() => setOpen(null)} />}
      {shelves.some((s) => s.sku === open) && <ItemPanel store={store} isOwner={isOwner} shelf={shelves.find((s) => s.sku === open)} onChanged={reload} onClose={() => setOpen(null)} />}
    </>
  );
}
