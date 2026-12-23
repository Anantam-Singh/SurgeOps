import { useEffect, useState } from "react";
import { api, session, useLive, when } from "./api";
import Stock from "./Stock";
import Stores from "./Stores";
import Orders from "./Orders";
import History from "./History";
import Team from "./Team";

const VIEWS = { stock: "Stock", orders: "Orders", history: "History", team: "Workers" };
const STORE_KEY = "stockroom_store";

export default function App() {
  const [signedIn, setSignedIn] = useState(Boolean(session.get()));
  useEffect(() => {
    const onSignedOut = () => setSignedIn(false);
    window.addEventListener("signed-out", onSignedOut);
    return () => window.removeEventListener("signed-out", onSignedOut);
  }, []);
  return signedIn ? <Console onSignOut={() => (session.clear(), setSignedIn(false))} /> : <SignIn onDone={() => setSignedIn(true)} />;
}

function Console({ onSignOut }) {
  const [view, setView] = useState("stock");
  const [chosen, setChosen] = useState(() => localStorage.getItem(STORE_KEY) ?? "");
  const { data: board, error, reload } = useLive("/board");
  const isOwner = board?.me.role === "owner";
  // A worker is always in their own store; the server sends no other.
  const store = (isOwner ? board?.stores.find((s) => s._id === chosen) : board?.stores[0]) ?? null;
  const newOrders = (board?.openOrders ?? []).filter((o) => o.stage === "received" && (!store || o.storeId === store._id)).reduce((n, o) => n + o.count, 0);

  function choose(id) {
    localStorage.setItem(STORE_KEY, id);
    setChosen(id);
  }
  useEffect(() => {
    document.title = newOrders ? `(${newOrders}) Stockroom` : "Stockroom";
  }, [newOrders]);

  return (
    <>
      <header className="topbar">
        <span className="brand">Stockroom</span>
        {isOwner && (
          <select className="store-pick" aria-label="Store" value={store?._id ?? ""} onChange={(e) => choose(e.target.value)}>
            <option value="">All stores</option>
            {board.stores.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        )}
        {board && !isOwner && <span className="my-store">{store?.name}</span>}
        <nav aria-label="Main">
          {Object.entries(VIEWS).filter(([key]) => key !== "team" || isOwner).map(([key, label]) => (
            <button key={key} aria-current={view === key ? "page" : undefined} onClick={() => setView(key)}>
              {label}
              {key === "orders" && newOrders > 0 && <span className="count" aria-label={`${newOrders} new`}>{newOrders}</span>}
            </button>
          ))}
        </nav>
        <button className="quiet" onClick={onSignOut}>Sign out</button>
      </header>
      <main>
        {error && <p className="notice bad" role="alert">{error}</p>}
        {board && <Connection {...board.connection} />}
        {!board ? (
          !error && <p className="muted">Loading…</p>
        ) : view === "orders" ? (
          <Orders key={store?._id} store={store} board={board} onMoved={reload} />
        ) : view === "history" ? (
          <History key={store?._id} store={store} board={board} />
        ) : view === "team" && isOwner ? (
          <Team stores={board.stores} />
        ) : store ? (
          <Stock key={store._id} store={store} board={board} reload={reload} onOrders={() => setView("orders")} />
        ) : (
          <Stores board={board} onChoose={choose} />
        )}
      </main>
    </>
  );
}

/** Says something only when sales aren't reaching SurgeOps. */
function Connection({ connected, lastSyncAt, ordersWaiting, ordersFailed, error }) {
  if (connected && !ordersFailed) return null;
  return (
    <p className="notice" role="status">
      {connected
        ? `SurgeOps refused ${ordersFailed} ${ordersFailed === 1 ? "order" : "orders"}, so its demand figures may be off. Selling isn't affected.`
        : `SurgeOps is offline${lastSyncAt ? ` since ${when(lastSyncAt)}` : ""}. You can keep working: ${ordersWaiting ? `${ordersWaiting} orders are` : "orders will be"} sent when it is back.`}
      {error && connected && <small>{error}</small>}
    </p>
  );
}

function SignIn({ onDone }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const { login, password } = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError(null);
    try {
      session.set((await api("/login", { method: "POST", body: { login, password } })).token);
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="signin">
      <form onSubmit={submit}>
        <h1 className="brand">Stockroom</h1>
        <p>Owners use their email. Workers use the login the owner gave them.</p>
        <label>Login<input name="login" autoCapitalize="none" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Sign in</button>
      </form>
    </div>
  );
}
