/**
 * savedForecast.repository.js
 * The last trained demand forecast, kept in the database so a server that
 * restarts (or wakes up, on free hosting) can use it at once instead of
 * training again. ONLY this file touches Mongoose/MongoDB for it.
 */

const mongoose = require("mongoose");

const savedForecastSchema = new mongoose.Schema({
  _id: String,
  modelVersion: { type: String, required: true },
  trainedAt: { type: Date, required: true },
  json: { type: String, required: true },
});
const SavedForecast = mongoose.model("SavedForecast", savedForecastSchema);

const ID = "demand";

async function save({ modelVersion, trainedAt, json }) {
  await SavedForecast.updateOne({ _id: ID }, { $set: { modelVersion, trainedAt, json } }, { upsert: true });
}

const find = (modelVersion) => SavedForecast.findOne({ _id: ID, modelVersion }).lean();

module.exports = { save, find };
