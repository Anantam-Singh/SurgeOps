const { PORT, INTEGRATION_KEY } = require("./config");
if (!INTEGRATION_KEY) {
  console.error('Missing in Jhatpat\'s server/.env: INTEGRATION_KEY. Copy it from Stockroom\'s server/.env.');
  process.exit(1);
}

const razorpay = require("./razorpay");
const { startSweep } = require("./payments");

require("./app").listen(PORT, (err) => {
  if (err) {
    console.error(`Shop server couldn't start: ${err.message}`);
    process.exit(1);
  }
  console.log(`Shop server on http://localhost:${PORT}`);
  if (razorpay.enabled) startSweep();
  else console.log("Online payment is off. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to server/.env to turn it on.");
});
