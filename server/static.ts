import express, { type Express } from "express";
import fs from "fs";
import path from "path";

export function serveStatic(app: Express) {
  const distPath = path.resolve(__dirname, "public");
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  // Files in /assets have a content hash in their name: cache them for a year.
  // Everything else (index.html, sw.js) must be checked on every visit so updates arrive.
  app.use(express.static(distPath, {
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }));

  // A missing file (an old /assets/page-abc123.js after a new deploy, or any
  // path with a file extension) must answer 404, not index.html: otherwise the
  // browser gets HTML where it expected JavaScript and the page crashes with
  // "'text/html' is not a valid JavaScript MIME type" instead of reloading.
  app.use((req, res, next) => {
    const p = req.path;
    if (p.startsWith("/assets/") || /\.[a-z0-9]{1,8}$/i.test(p)) {
      res.setHeader("Cache-Control", "no-store");
      res.status(404).type("text/plain").send("Not found");
      return;
    }
    next();
  });

  // fall through to index.html for app pages
  app.use("/{*path}", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
