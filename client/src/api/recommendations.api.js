// api/recommendations.api.js
import { client } from "./client";

export const listRecommendations = (params) => client.get("/api/recommendations", { params });
export const generateRecommendations = (body) => client.post("/api/recommendations/generate", body);
export const updateRecommendation = (id, status) =>
  client.patch(`/api/recommendations/${id}/status`, { status });
