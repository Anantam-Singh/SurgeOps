import { client } from "./client";

// { trained, sampleCount, lastTrainedAt, topFeatures, modelVersion }
export const getModelStatus = () => client.get("/api/ml/status");

// Retrain the demand-forecast model on the latest order history.
export const trainModel = () => client.post("/api/ml/train");
