const http = require("http");
const fs = require("fs");
const path = require("path");

const observerPort = Number(process.env.OBSERVER_PORT || 3001);
const observerHost = process.env.HOST || "127.0.0.1";
const logFile = process.env.LOG_FILE || path.join(__dirname, "logs", "proxy.log");
const publicDir = path.join(__dirname, "public");
const clients = new Set();

fs.mkdirSync(path.dirname(logFile), { recursive: true });
if (!fs.existsSync(logFile)) {
  fs.writeFileSync(logFile, "");
}

let lastKnownSize = fs.statSync(logFile).size;

function sendEvent(res, event, payload) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function parseLogLines(content) {
  return content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        return {
          type: "parser_error",
          timestamp: new Date().toISOString(),
          raw: line,
          error: error.message
        };
      }
    });
}

function readRecentEntries(limit = 50) {
  const content = fs.readFileSync(logFile, "utf8");
  const entries = parseLogLines(content);
  return entries.slice(-limit);
}

function broadcastEntries(entries) {
  if (entries.length === 0) {
    return;
  }

  for (const client of clients) {
    for (const entry of entries) {
      sendEvent(client, "log", entry);
    }
  }
}

setInterval(() => {
  let stats;
  try {
    stats = fs.statSync(logFile);
  } catch (error) {
    return;
  }

  if (stats.size < lastKnownSize) {
    lastKnownSize = stats.size;
    return;
  }

  if (stats.size === lastKnownSize) {
    return;
  }

  const stream = fs.createReadStream(logFile, {
    start: lastKnownSize,
    end: stats.size - 1,
    encoding: "utf8"
  });

  let content = "";
  stream.on("data", (chunk) => {
    content += chunk;
  });

  stream.on("end", () => {
    lastKnownSize = stats.size;
    broadcastEntries(parseLogLines(content));
  });
}, 500);

function serveFile(res, filePath, contentType) {
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    res.writeHead(200, { "content-type": contentType });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  if (req.url === "/events") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive"
    });

    clients.add(res);
    sendEvent(res, "bootstrap", readRecentEntries());

    req.on("close", () => {
      clients.delete(res);
    });
    return;
  }

  if (req.url === "/api/logs") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(readRecentEntries(100)));
    return;
  }

  if (req.url === "/app.js") {
    serveFile(res, path.join(publicDir, "app.js"), "application/javascript; charset=utf-8");
    return;
  }

  if (req.url === "/styles.css") {
    serveFile(res, path.join(publicDir, "styles.css"), "text/css; charset=utf-8");
    return;
  }

  if (req.url === "/logo.svg") {
    serveFile(res, path.join(publicDir, "logo.svg"), "image/svg+xml");
    return;
  }

  serveFile(res, path.join(publicDir, "index.html"), "text/html; charset=utf-8");
});

server.listen(observerPort, observerHost, () => {
  console.log(`Observer UI listening on http://${observerHost}:${observerPort}`);
  console.log(`Watching logs from ${logFile}`);
});
