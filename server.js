const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const target = process.env.TARGET_URL;
const logFile = process.env.LOG_FILE || path.join(__dirname, "logs", "proxy.log");

if (!target) {
  console.error("Missing TARGET_URL environment variable.");
  process.exit(1);
}

let targetUrl;
try {
  targetUrl = new URL(target);
} catch (error) {
  console.error("Invalid TARGET_URL:", error.message);
  process.exit(1);
}

const client = targetUrl.protocol === "https:" ? https : http;
fs.mkdirSync(path.dirname(logFile), { recursive: true });
const logStream = fs.createWriteStream(logFile, { flags: "a" });

function toLoggableBody(chunks) {
  if (chunks.length === 0) {
    return "";
  }

  const body = Buffer.concat(chunks);
  return body.toString("utf8");
}

function isTextLikeContentType(contentType = "") {
  const normalized = String(contentType).toLowerCase();

  return (
    normalized.startsWith("text/") ||
    normalized.includes("json") ||
    normalized.includes("xml") ||
    normalized.includes("javascript") ||
    normalized.includes("x-www-form-urlencoded") ||
    normalized.includes("graphql")
  );
}

function serializeBody(chunks, headers = {}) {
  if (chunks.length === 0) {
    return {
      body: "",
      bodyEncoding: "utf8",
      bodyBase64: null
    };
  }

  const contentType = headers["content-type"] || headers["Content-Type"] || "";
  const bodyBuffer = Buffer.concat(chunks);

  if (isTextLikeContentType(contentType)) {
    return {
      body: bodyBuffer.toString("utf8"),
      bodyEncoding: "utf8",
      bodyBase64: null
    };
  }

  return {
    body: `[binary ${contentType || "application/octet-stream"} ${bodyBuffer.length} bytes]`,
    bodyEncoding: "base64",
    bodyBase64: bodyBuffer.toString("base64")
  };
}

function writeLog(entry) {
  logStream.write(`${JSON.stringify(entry)}\n`);
}

function buildForwardHeaders(req, upstreamUrl) {
  const headers = { ...req.headers };

  // Hop-by-hop headers must not be forwarded.
  delete headers.connection;
  delete headers["proxy-connection"];
  delete headers["keep-alive"];
  delete headers["transfer-encoding"];
  delete headers.upgrade;
  delete headers["http2-settings"];
  delete headers.te;
  delete headers.trailer;

  headers.host = upstreamUrl.host;
  return headers;
}

const server = http.createServer((req, res) => {
  const startedAt = new Date();
  const startedAtMs = Date.now();
  const requestId = crypto.randomUUID();
  const requestChunks = [];
  const incomingUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, targetUrl);

  const options = {
    protocol: upstreamUrl.protocol,
    hostname: upstreamUrl.hostname,
    port: upstreamUrl.port || (upstreamUrl.protocol === "https:" ? 443 : 80),
    method: req.method,
    path: upstreamUrl.pathname + upstreamUrl.search,
    headers: buildForwardHeaders(req, upstreamUrl)
  };

  const upstreamReq = client.request(options, (upstreamRes) => {
    const responseChunks = [];

    upstreamRes.on("data", (chunk) => {
      responseChunks.push(Buffer.from(chunk));
    });

    upstreamRes.on("end", () => {
      const requestBody = serializeBody(requestChunks, req.headers);
      const responseBody = serializeBody(responseChunks, upstreamRes.headers);

      writeLog({
        id: requestId,
        timestamp: new Date().toISOString(),
        type: "proxy_transaction",
        durationMs: Date.now() - startedAtMs,
        request: {
          startedAt: startedAt.toISOString(),
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: requestBody.body,
          bodyEncoding: requestBody.bodyEncoding,
          bodyBase64: requestBody.bodyBase64
        },
        upstream: {
          target: upstreamUrl.toString(),
          statusCode: upstreamRes.statusCode || 502,
          headers: upstreamRes.headers,
          body: responseBody.body,
          bodyEncoding: responseBody.bodyEncoding,
          bodyBase64: responseBody.bodyBase64
        }
      });
    });

    res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
    upstreamRes.pipe(res);
  });

  upstreamReq.on("error", (error) => {
    const requestBody = serializeBody(requestChunks, req.headers);

    writeLog({
      id: requestId,
      timestamp: new Date().toISOString(),
      type: "proxy_error",
      durationMs: Date.now() - startedAtMs,
      request: {
        startedAt: startedAt.toISOString(),
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: requestBody.body,
        bodyEncoding: requestBody.bodyEncoding,
        bodyBase64: requestBody.bodyBase64
      },
      upstream: {
        target: upstreamUrl.toString()
      },
      error: {
        message: error.message
      }
    });

    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json" });
    }

    res.end(
      JSON.stringify({
        error: "Bad Gateway",
        message: error.message
      })
    );
  });

  req.on("data", (chunk) => {
    requestChunks.push(Buffer.from(chunk));
  });

  req.pipe(upstreamReq);
});

server.listen(port, host, () => {
  console.log(`Proxy server listening on http://${host}:${port}`);
  console.log(`Forwarding all requests to ${targetUrl.origin}`);
  console.log(`Writing logs to ${logFile}`);
});
