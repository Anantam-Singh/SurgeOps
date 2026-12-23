const express = require("express");
const cors = require("cors");
const { CLIENT_URL } = require("./config");
const { errorHandler, notFound, ok } = require("./lib/errors");

const app = express();
app.use(cors({ origin: CLIENT_URL }));
app.use(express.json({ limit: "200kb" }));

app.get("/api/health", (req, res) => ok(res, { service: "inventory" }));
app.use("/api/internal", require("./routes/internal"));
app.use("/api", require("./routes/console"));
require("./lib/website")(app);
app.use((req, res, next) => next(notFound("Route not found.")));
app.use(errorHandler);

module.exports = app;
