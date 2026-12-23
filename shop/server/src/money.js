/** What razorpay.js and its practice stand-in share. */
module.exports = {
  CURRENCY: "INR",
  toPaise: (rupees) => Math.round(rupees * 100),
  METHODS: ["upi", "card", "netbanking", "wallet"], // Razorpay's names for them
};
