import { client } from "./client";

// Generates a realistic burst of orders for one store server-side and runs a
// detection sweep over it (see server/src/modules/orders/orderSimulator.js).
export const simulateBurst = (body) => client.post("/api/orders/simulate", body);
