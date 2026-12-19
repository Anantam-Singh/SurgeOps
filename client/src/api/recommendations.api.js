import { client } from "./client";

export const listRecommendations = (params) => client.get("/api/recommendations", { params });
export const updateRecommendation = (id, status) =>
  client.patch(`/api/recommendations/${id}/status`, { status });
