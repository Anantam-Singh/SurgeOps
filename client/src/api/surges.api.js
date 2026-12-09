// api/surges.api.js
import { client } from "./client";

export const listSurges = (params) => client.get("/api/surges", { params });
export const runDetect = (body) => client.post("/api/surges/detect", body);
