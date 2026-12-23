const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
let loading = null;

/** Razorpay's window. Loaded only when someone chooses to pay online. */
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = resolve;
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("The payment window couldn't open. Check your connection, or pay in cash."));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Opens the payment window. Resolves to `{ paymentId, signature }` once paid,
 * or null if the shopper closed it. Failed attempts can be retried inside it.
 */
async function openWindow({ payment, name, phone }) {
  await loadRazorpay();
  return new Promise((resolve) => {
    new window.Razorpay({
      key: payment.keyId,
      order_id: payment.providerOrderId,
      amount: payment.amount,
      currency: payment.currency,
      timeout: payment.holdSeconds,
      name: "Jhatpat",
      description: "Grocery order",
      prefill: { name, ...(phone && { contact: `+91${phone}` }) },
      theme: { color: "#0b7a34" },
      handler: (r) => resolve({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The shopper has paid by now, so keep trying if the connection drops. */
async function confirm(api, path, body) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await wait(1500 * attempt);
    try {
      const order = await api(path, { method: "POST", body });
      if (order.status === "placed") return order;
    } catch (err) {
      if (err.code === "PAYMENT_NOT_VERIFIED") throw err;
    }
  }
  throw new Error("Your payment is still being checked. The order will show up in My orders within a few minutes. If it doesn't, you won't be charged.");
}

/** Returns the placed order, or null if the shopper decided not to pay. */
export async function payOnline({ api, order, customerId, name, phone }) {
  const path = `/orders/${order.id}/payment`;
  let proof = null;
  let failure = null;
  try {
    proof = await openWindow({ payment: order.payment, name, phone });
  } catch (err) {
    failure = err;
  }
  if (proof) return confirm(api, `${path}/confirm`, { customerId, ...proof });

  // Puts the held items back. If the payment went through after all, the order stands.
  const result = await api(`${path}/cancel`, { method: "POST", body: { customerId } }).catch(() => null);
  if (result?.status === "placed") return result;
  if (failure) throw failure;
  return null;
}
