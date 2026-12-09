// api/areas.api.js
import { client } from "./client";

export const getAreas = (params) => client.get("/api/areas", { params });
export const getAreaById = (id) => client.get(`/api/areas/${id}`);
export const registerArea = (body) => client.post("/api/areas", body);
export const updateArea = (id, body) => client.patch(`/api/areas/${id}`, body);
export const adjustAreaStock = (id, category, deltaUnits) =>
  client.patch(`/api/areas/${id}/stock`, { category, deltaUnits });
