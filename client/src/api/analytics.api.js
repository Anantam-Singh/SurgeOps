// api/analytics.api.js
import { client } from "./client";

export const getAreaDemand = (params) => client.get("/api/analytics/area-demand", { params });
export const getVelocityCurve = (params) => client.get("/api/analytics/velocity-curve", { params });
