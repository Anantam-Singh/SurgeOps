import { useState } from "react";
import { api } from "./api";

const WORDS = ["", "Bad", "Not great", "Okay", "Good", "Great"];

/** Shown once an order has arrived. The store reads it in Stockroom. */
export default function Feedback({ order, customerId, onSent }) {
  const [rating, setRating] = useState(order.feedback?.rating ?? 0);
  const [comment, setComment] = useState(order.feedback?.comment ?? "");
  const [editing, setEditing] = useState(!order.feedback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!editing) {
    return (
      <section className="card rating">
        <h2>Your rating</h2>
        <p>{WORDS[order.feedback.rating]}, {order.feedback.rating} out of 5</p>
        {order.feedback.comment && <p className="size">{order.feedback.comment}</p>}
        <button className="plain" onClick={() => setEditing(true)}>Change</button>
      </section>
    );
  }

  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/orders/${order.id}/feedback`, { method: "POST", body: { customerId, rating, comment } });
      await onSent();
      setEditing(false);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form className="card stack" onSubmit={send}>
      <h2>How was this order?</h2>
      <div className="stars" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={`inline star ${n <= rating ? "on" : ""}`}>
            <input type="radio" name="rating" className="sr" checked={rating === n} onChange={() => setRating(n)} />
            <span className="sr">{n} out of 5, {WORDS[n]}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z" /></svg>
          </label>
        ))}
        <span aria-hidden="true">{WORDS[rating]}</span>
      </div>
      <label>Anything missing, damaged or especially good? (optional)
        <textarea rows={2} maxLength={300} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="order-actions"><button className="add" disabled={!rating || busy}>{busy ? "Sending…" : "Send to the store"}</button></div>
    </form>
  );
}
