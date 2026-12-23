import { useState } from "react";
import { api, useLive } from "./api";
import Dialog, { Head } from "./Dialog";

/** The owner's list of workers. Each one works in, and sees, a single store. */
export default function Team({ stores }) {
  const { data: workers, error, reload } = useLive("/workers", 15000);
  const [open, setOpen] = useState(null); // "add", or { worker, what: "password" | "remove" }
  const [message, setMessage] = useState(null);

  async function move(worker, storeId) {
    try {
      await api(`/workers/${worker._id}`, { method: "PATCH", body: { storeId } });
      setMessage({ text: `${worker.name} now works at ${stores.find((s) => s._id === storeId).name}.` });
    } catch (err) {
      setMessage({ bad: true, text: err.message });
    }
    reload();
  }
  const done = (text) => (setOpen(null), setMessage({ text }), reload());

  return (
    <>
      <div className="lead">
        <h1>Workers</h1>
        <button className="primary" onClick={() => setOpen("add")}>Add a worker</button>
      </div>
      <p className="muted">A worker sees the stock, orders and history of one store. Only you can add products, change prices and see every store.</p>
      {(message || error) && <p className={`notice ${message?.bad || error ? "bad" : ""}`} role="status">{error ?? message.text}</p>}
      {workers?.length === 0 && <p className="empty">No workers yet. Add one and give them their login and password.</p>}
      {workers?.length > 0 && (
        <ul className="team">
          {workers.map((w) => (
            <li key={w._id}>
              <span><strong>{w.name}</strong><small>Login: {w.login}</small></span>
              <select aria-label={`Store of ${w.name}`} value={w.storeId} onChange={(e) => move(w, e.target.value)}>
                {stores.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
              </select>
              <button onClick={() => setOpen({ worker: w, what: "password" })}>New password</button>
              <button onClick={() => setOpen({ worker: w, what: "remove" })}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {open === "add" && <AddWorker stores={stores} onDone={done} onClose={() => setOpen(null)} />}
      {open?.what === "password" && <NewPassword worker={open.worker} onDone={done} onClose={() => setOpen(null)} />}
      {open?.what === "remove" && <Remove worker={open.worker} onDone={done} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Sends a form's request and shows what went wrong, if anything did. */
function useSend(onDone) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function send(path, options, text) {
    setBusy(true);
    setError(null);
    try {
      await api(path, options);
      onDone(text);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return { send, busy, problem: error && <p className="notice bad" role="alert">{error}</p> };
}
const values = (e) => (e.preventDefault(), Object.fromEntries(new FormData(e.currentTarget)));
const Password = () => <label>Password, at least 8 characters<input name="password" autoComplete="new-password" minLength={8} maxLength={100} required /></label>;

function AddWorker({ stores, onDone, onClose }) {
  const { send, busy, problem } = useSend(onDone);
  function submit(e) {
    const body = values(e);
    send("/workers", { method: "POST", body }, `${body.name} can sign in now with the login ${body.login.toLowerCase()}.`);
  }
  return (
    <Dialog label="Add a worker" onClose={onClose}>
      <Head title="Add a worker" onClose={onClose}>Give them the login and password yourself; nothing is sent.</Head>
      <form onSubmit={submit}>
        <label>Name<input name="name" maxLength={60} required autoFocus /></label>
        <label>Store<select name="storeId" defaultValue="" required><option value="" disabled>Choose a store</option>{stores.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</select></label>
        <label>Login, one word<input name="login" pattern="[A-Za-z0-9._\-]{3,30}" title="3 to 30 letters or numbers, without spaces" autoCapitalize="none" autoComplete="off" required /></label>
        <Password />
        {problem}
        <button className="primary" disabled={busy}>Add worker</button>
      </form>
    </Dialog>
  );
}

function NewPassword({ worker, onDone, onClose }) {
  const { send, busy, problem } = useSend(onDone);
  return (
    <Dialog label="New password" onClose={onClose}>
      <Head title={`New password for ${worker.name}`} onClose={onClose}>They are signed out everywhere and need this one to sign in.</Head>
      <form onSubmit={(e) => send(`/workers/${worker._id}`, { method: "PATCH", body: { password: values(e).password } }, `${worker.name} has a new password.`)}>
        <Password />
        {problem}
        <button className="primary" disabled={busy}>Save password</button>
      </form>
    </Dialog>
  );
}

function Remove({ worker, onDone, onClose }) {
  const { send, busy, problem } = useSend(onDone);
  return (
    <Dialog label="Remove worker" onClose={onClose}>
      <Head title={`Remove ${worker.name}?`} onClose={onClose}>They are signed out at once. What they did stays in the history.</Head>
      {problem}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => send(`/workers/${worker._id}`, { method: "DELETE" }, `${worker.name} was removed.`)}>Remove</button>
        <button onClick={onClose}>Keep</button>
      </div>
    </Dialog>
  );
}
