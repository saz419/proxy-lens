# ProxyLens

`ProxyLens` is a Node.js reverse proxy plus a realtime log observation UI.

It forwards incoming requests to a target server while preserving:

- HTTP method
- Path and query parameters
- Headers
- Request body

It also records each transaction and exposes a browser-based observer UI for viewing:

- Request and response bodies
- Request and response headers
- Status codes
- Errors
- Duration
- Live traffic updates

## Project Structure

```text
server.js            # Proxy server
observer-server.js   # Log observer web server
start.js             # Starts both servers together
public/              # Observer UI assets
logs/proxy.log       # JSONL log output
```

## Requirements

- Node.js `18+`

## Run

```bash
TARGET_URL=https://example.com npm start
```

This starts:

- Proxy server on `http://127.0.0.1:3000`
- Observer UI on `http://127.0.0.1:3001`

## Configuration

You can override the defaults with environment variables:

```bash
TARGET_URL=https://example.com
PORT=3000
OBSERVER_PORT=3001
HOST=127.0.0.1
LOG_FILE=./logs/proxy.log
```

## Example

If the proxy receives:

```bash
curl -X POST "http://127.0.0.1:3000/api/users?id=1" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token" \
  -d '{"name":"Sara"}'
```

it forwards the request to:

```text
https://example.com/api/users?id=1
```

with the same method, headers, and body.

## Logging

Every proxied transaction is appended as one JSON line to `logs/proxy.log` by default.

Each entry includes:

- Request ID
- Timestamp
- Request method
- Request URL
- Request headers
- Request body
- Upstream target URL
- Response status
- Response headers
- Response body
- Error details
- Duration in milliseconds

## Observer UI

Open:

```text
http://127.0.0.1:3001
```

The observer UI supports:

- Live request updates
- Search/filtering
- Request selection and detail view
- JSON prettify toggle for request and response bodies
- Light and dark mode

## Notes

- Request and response bodies are logged as-is, so sensitive data can be written to disk.
- Binary payloads may not display cleanly in the observer UI because logs are stored as text.
- The current UI is a static HTML/CSS/JS app served by Node.js.
