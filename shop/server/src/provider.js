/** Who takes online payments: Razorpay once its keys are set, else the practice stand-in if that is allowed. */
const razorpay = require("./razorpay");
const practice = require("./practicePayments");

module.exports = !razorpay.enabled && practice.enabled ? practice : razorpay;
