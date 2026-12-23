const { PORT, INTEGRATION_KEY } = require("./config");
if (!INTEGRATION_KEY) {
  console.error('Missing in Jhatpat\'s server/.env: INTEGRATION_KEY. Copy it from Stockroom\'s server/.env.');
  process.exit(1);
}

const provider = require("./provider");
const practice = require("./practicePayments");
const { startSweep } = require("./payments");
const { wakeOthers } = require("./upstream");
wakeOthers();

require("./app").listen(PORT, (err) => {
  if (err) {
    console.error(`Shop server couldn't start: ${err.message}`);
    process.exit(1);
  }
  console.log(`Shop server on http://localhost:${PORT}`);
  if (provider.enabled) startSweep();
  if (provider === practice) console.log("Online payments are for practice only: no money moves. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to server/.env for real ones.");
  else if (!provider.enabled) console.log("Online payment is off. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to server/.env to turn it on.");
});
