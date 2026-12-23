import { client } from "./client";

// Whether this account's stores and orders come from the Inventory app.
export const getInventoryStatus = () => client.get("/api/integrations/inventory/status");
