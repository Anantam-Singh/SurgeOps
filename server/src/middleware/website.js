const { existsSync } = require("fs");
const path = require("path");
const express = require("express");

const DIST = path.join(__dirname, "../../../client/dist");

/** Once the website is built, this server delivers it too, so the whole app is one address. */
function serveWebsite(app) {
  if (!existsSync(path.join(DIST, "index.html"))) return;
  app.use("/assets", express.static(path.join(DIST, "assets"), { immutable: true, maxAge: "1y" }));
  app.use(express.static(DIST));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api") || req.path.startsWith("/assets")) return next();
    res.sendFile(path.join(DIST, "index.html"));
  });
}

module.exports = serveWebsite;
