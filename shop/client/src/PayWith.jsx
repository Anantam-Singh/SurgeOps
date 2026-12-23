import { useState } from "react";
import { api, rupees } from "./api";
import Dialog from "./Dialog";

/** Every way to pay. The ids of the online ones are Razorpay's own names. */
export const WAYS = [
  { id: "upi", label: "UPI", hint: "Google Pay, PhonePe, Paytm or any UPI app", icon: <><path d="M7 3h10v18H7z" /><path d="M11 18h2" /><path d="M10 9l2-3 2 3M10 11l2 3 2-3" /></> },
  { id: "card", label: "Credit or debit card", hint: "Visa, Mastercard or RuPay", icon: <><path d="M3 6h18v12H3z" /><path d="M3 10h18M6 15h4" /></> },
  { id: "netbanking", label: "Netbanking", hint: "Pay from your bank account", icon: <><path d="M3 9l9-5 9 5zM4 20h16" /><path d="M6 12v5M10 12v5M14 12v5M18 12v5" /></> },
  { id: "wallet", label: "Wallet", hint: "Mobile wallets such as MobiKwik", icon: <><path d="M4 7h16v12H4zM4 7l12-3v3" /><path d="M15 12h5v3h-5z" /></> },
  { id: "cash", label: "Cash on delivery", hint: "Pay the rider when your order arrives", icon: <><path d="M3 7h18v10H3z" /><circle cx="12" cy="12" r="2.4" /><path d="M6 10v4M18 10v4" /></> },
];

const NAMES = { upi: "UPI", card: "card", netbanking: "netbanking", wallet: "a wallet", emi: "card EMI", paylater: "pay later" };

/** "Paid with UPI", for orders that are already paid. */
export const paidLabel = (order) => `Paid ${NAMES[order.paidWith] ? `with ${NAMES[order.paidWith]}` : "online"}${order.practice ? " (practice)" : ""}`;

export default function PayWith({ value, onChange, config }) {
  const note = !config.onlinePayment
    ? "Only cash for now. This shop hasn't set up online payment yet."
    : { practice: "Online payments are for practice here: no money is taken.", test: "Test mode: no real money is taken.", live: "Online payments are secured by Razorpay." }[config.paymentMode];
  return (
    <fieldset className="panel ways">
      <legend className="sr">Payment</legend>
      <h3>Pay with</h3>
      {WAYS.filter((w) => config.onlinePayment || w.id === "cash").map((w) => (
        <label className="choice" key={w.id}>
          <input type="radio" name="way" checked={value === w.id} onChange={() => onChange(w.id)} />
          <span>{w.label}<small>{w.hint}</small></span>
          <svg viewBox="0 0 24 24" aria-hidden="true">{w.icon}</svg>
        </label>
      ))}
      <small className="ways-note">{note}</small>
    </fieldset>
  );
}

/**
 * Takes the place of Razorpay's window until the shop has its keys. Asks for no
 * card, bank or UPI details. `onDone` gets the proof of payment, or null if closed.
 */
export function PracticePayment({ order, customerId, way, onDone }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const { label } = WAYS.find((w) => w.id === way);

  async function pay() {
    setBusy(true);
    setProblem(null);
    try {
      onDone(await api(`/orders/${order.id}/payment/practice`, { method: "POST", body: { customerId, method: way } }));
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog label="Practice payment" onClose={() => !busy && onDone(null)} className="sheet practice">
      <div className="drawer-head">
        <h2>Practice payment</h2>
        <button className="close" onClick={() => onDone(null)} disabled={busy} aria-label="Close without paying">×</button>
      </div>
      <div className="practice-sum">
        <span>{label}</span>
        <strong>{rupees(order.total)}</strong>
      </div>
      <p>No money is taken. Razorpay's real payment page opens here once the shop's owner adds their Razorpay keys.</p>
      {problem && <p className="alert" role="alert">{problem}</p>}
      <button className="big" disabled={busy} onClick={pay}>{busy ? "Paying…" : "Pretend to pay"}</button>
      <button className="plain" disabled={busy} onClick={() => setProblem("The payment was declined, as it can be with a real bank. Try again, or close this and choose another way to pay.")}>
        Pretend the bank says no
      </button>
    </Dialog>
  );
}
