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
async function openWindow({ payment, way, name, phone }) {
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
      // What they chose comes first; the other ways stay below it in case it fails.
      config: {
        display: {
          blocks: { chosen: { name: "Your choice", instruments: [{ method: way }] } },
          sequence: ["block.chosen"],
          preferences: { show_default_blocks: true },
        },
      },
      handler: (r) => resolve({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The shopper has paid by now, so keep trying if the connection drops. */
async function confirm(api, path, body) {
  let tooLate = false;
  for (let attempt = 0; attempt < 4 && !tooLate; attempt++) {
    if (attempt) await wait(1500 * attempt);
    try {
      const order = await api(path, { method: "POST", body });
      if (order.status === "placed") return order;
      if (order.status === "cancelled") tooLate = true;
    } catch (err) {
      if (err.code === "PAYMENT_NOT_VERIFIED") throw err;
    }
  }
  if (tooLate) throw new Error("That took more than 15 minutes, so the items went back on the shelf. You haven't been charged. Please order again.");
  throw new Error("Your payment is still being checked. The order will show up in My orders within a few minutes. If it doesn't, you won't be charged.");
}

/**
 * Returns the placed order, or null if the shopper decided not to pay.
 * `practice(order)` replaces Razorpay's window while the shop has no keys.
 */
export async function payOnline({ api, order, customerId, way, name, phone, practice }) {
  const path = `/orders/${order.id}/payment`;
  let proof = null;
  let failure = null;
  try {
    proof = await (practice ? practice(order) : openWindow({ payment: order.payment, way, name, phone }));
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
