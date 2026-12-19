import { client } from "./client";

export const getAreas = (params) => client.get("/api/areas", { params });
