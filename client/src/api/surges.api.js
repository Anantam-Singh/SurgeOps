import { client } from "./client";

// Open surge alerts raised by the detector.
export const listSurges = (params) => client.get("/api/surges", { params });

// Run one detection sweep across every store on the account.
export const runDetect = (body) => client.post("/api/surges/detect", body);

// Live current-vs-baseline demand for every store × category.
export const getAreaDemand = (params) => client.get("/api/analytics/area-demand", { params });
