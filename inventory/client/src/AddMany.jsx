import { useMemo, useRef, useState } from "react";
import { api, capitalize, plural, randomId } from "./api";
import { readList } from "./bulk";
import Dialog, { Head } from "./Dialog";
import PackArt from "./PackArt";

/**
 * Stock for many items in one go: fill in a list, or paste one from Excel, a
 * CSV file or a message. The owner can add names we don't know as new products.
 */
export default function AddMany({ store, isOwner, shelves, categories, onChanged, onClose }) {
  const [mode, setMode] = useState("list");
  const [units, setUnits] = useState({}); // sku -> what was typed
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [lines, setLines] = useState(null); // the pasted list, once read
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const batchId = useRef(randomId());
  const products = useMemo(() => shelves.map((s) => s.product), [shelves]);

  const query = search.trim().toLowerCase();
  const filled = Object.entries(units).filter(([, n]) => Number(n) > 0);
  const change = (i, next) => setLines(lines.map((l, j) => (j === i ? { ...l, ...next } : l)));

  const isReady = (l) => l.skip || (Number(l.units) > 0 && (l.product || (l.isNew && Number(l.price) > 0 && l.aisle?.trim())));
  const used = lines?.filter((l) => !l.skip) ?? [];
  const canSave = mode === "list" ? filled.length > 0 : used.length > 0 && lines.every(isReady);
  const total = mode === "list" ? filled.reduce((n, [, u]) => n + Number(u), 0) : used.reduce((n, l) => n + Number(l.units || 0), 0);
  const count = mode === "list" ? filled.length : used.length;

  async function readFile(file) {
    if (!file) return;
    if (/\.(xlsx?|ods|pdf)$/i.test(file.name)) return setError("Open the file, copy the rows and paste them here. Only CSV and text files can be read directly.");
    read(await file.text());
  }
  function read(value) {
    setError(null);
    setText(value);
    const found = readList(value, products);
    if (!found.length) return setError("The list is empty.");
    if (found.length > 500) return setError("That's more than 500 rows. Paste it in parts.");
    setLines(found.map((l) => ({ ...l, units: l.units ?? "" })));
  }

  async function save() {
    setBusy(true);
    setError(null);
    const body =
      mode === "list"
        ? filled.map(([sku, n]) => ({ sku, units: Number(n) }))
        : used.map((l) =>
            l.product
              ? { sku: l.product.sku, units: Number(l.units) }
              : { units: Number(l.units), product: { name: l.name, size: l.size ?? "", category: l.category ?? categories[0], subCategory: l.aisle.trim(), unitPrice: Number(l.price) } }
          );
    try {
      const result = await api("/stock/receive", { method: "POST", body: { storeId: store._id, batchId: batchId.current, lines: body } });
      await onChanged();
      setDone(`Added ${plural(total, "unit")} of ${plural(result.items, "item")} to ${store.name}.`);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (done) {
    return (
      <Dialog label="Added" onClose={onClose}>
        <Head title="Done" onClose={onClose}>{done}</Head>
        <button className="primary" onClick={onClose}>Back to stock</button>
      </Dialog>
    );
  }

  return (
    <Dialog label="Add many items" onClose={onClose} className="wide">
      <Head title="Add many items" onClose={onClose}>What came in at {store.name}?</Head>
      <div className="chips" role="group" aria-label="How to add">
        <button aria-pressed={mode === "list"} onClick={() => setMode("list")}>Fill in the list</button>
        <button aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>Paste a list or open a file</button>
      </div>

      {mode === "list" ? (
        <>
          <input type="search" placeholder="Find an item" aria-label="Find an item" value={search} onChange={(e) => setSearch(e.target.value)} />
          <ul className="fill">
            {shelves
              .filter((s) => !query || `${s.product.name} ${s.product.subCategory}`.toLowerCase().includes(query))
              .map((s) => (
                <li key={s.sku}>
                  <span className="thumb"><PackArt pack={s.product.pack} /></span>
                  <span>{s.product.name}<small>{s.product.size}, {s.onHand} now{s.low && <b className="bad">, running low</b>}</small></span>
                  <span className="quick">
                    <button onClick={() => setUnits({ ...units, [s.sku]: String(Number(units[s.sku] || 0) + 10) })} aria-label={`10 more ${s.product.name}`}>+10</button>
                    <input type="number" inputMode="numeric" min="0" placeholder="0" aria-label={`How many ${s.product.name} came in`} value={units[s.sku] ?? ""} onChange={(e) => setUnits({ ...units, [s.sku]: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
                  </span>
                </li>
              ))}
          </ul>
        </>
      ) : !lines ? (
        <form onSubmit={(e) => (e.preventDefault(), read(text))}>
          <label>
            One item on each line, with how many came in
            <textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Toned milk 20\nEggs 30\nCola 500 ml, 24"} required />
          </label>
          <p className="muted">You can copy two columns from Excel or Google Sheets and paste them here.</p>
          <div className="actions">
            <button className="primary">Check the list</button>
            <label className="file">Open a CSV file<input type="file" accept=".csv,.tsv,.txt,text/plain,text/csv" onChange={(e) => (readFile(e.target.files[0]), (e.target.value = ""))} /></label>
          </div>
        </form>
      ) : (
        <>
          <ul className="check-list">
            {lines.map((l, i) => (
              <li key={i} className={l.skip ? "skipped" : isReady(l) ? "" : "todo"}>
                <div className="check-line">
                  <span>
                    <strong>{l.product ? `${l.product.name}, ${l.product.size}` : l.name}</strong>
                    {l.product && !l.sure && <small>You wrote “{l.name}”. Is this right?</small>}
                    {!l.product && !l.isNew && !l.skip && <small className="bad">{isOwner ? "Which item is this?" : "Which item is this? Only the owner can add new products."}</small>}
                  </span>
                  <input type="number" inputMode="numeric" min="1" placeholder="How many" aria-label={`How many ${l.name}`} disabled={l.skip} value={l.units} onChange={(e) => change(i, { units: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
                  <button className="quiet" onClick={() => change(i, { skip: !l.skip })}>{l.skip ? "Put back" : "Leave out"}</button>
                </div>
                {!l.skip && (!l.product || !l.sure) && (
                  <select aria-label={`Item for ${l.name}`} value={l.isNew ? "new" : (l.product?.sku ?? "")} onChange={(e) => change(i, e.target.value === "new" ? { product: null, isNew: true } : { product: products.find((p) => p.sku === e.target.value) ?? null, isNew: false, sure: false })}>
                    <option value="" disabled>Choose the item</option>
                    {isOwner && <option value="new">It's a new product</option>}
                    {products.map((p) => <option key={p.sku} value={p.sku}>{p.name}, {p.size}</option>)}
                  </select>
                )}
                {!l.skip && l.isNew && (
                  <div className="new-line">
                    <label>Price (₹)<input type="number" inputMode="numeric" min="1" value={l.price ?? ""} onChange={(e) => change(i, { price: e.target.value })} /></label>
                    <label>Size<input value={l.size ?? ""} onChange={(e) => change(i, { size: e.target.value })} placeholder="500 g" maxLength={30} /></label>
                    <label>Kind<select value={l.category ?? categories[0]} onChange={(e) => change(i, { category: e.target.value })}>{categories.map((c) => <option key={c} value={c}>{capitalize(c)}</option>)}</select></label>
                    <label>Aisle in Jhatpat<input value={l.aisle ?? ""} onChange={(e) => change(i, { aisle: e.target.value })} placeholder="Cold drinks" maxLength={40} /></label>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <button className="quiet" onClick={() => setLines(null)}>Change the list</button>
        </>
      )}

      {error && <p className="notice bad" role="alert">{error}</p>}
      {(mode === "list" || lines) && (
        <div className="save-bar">
          <button className="primary" disabled={!canSave || busy} onClick={save}>
            {busy ? "Adding…" : canSave ? `Add ${plural(total, "unit")} of ${plural(count, "item")}` : mode === "list" ? "Type how many came in" : "Finish the marked lines first"}
          </button>
        </div>
      )}
    </Dialog>
  );
}
