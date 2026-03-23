const state = {
  entries: [],
  selectedId: null,
  query: "",
  trafficFilter: "all"
};

let fallbackIdCounter = 0;
let previewObjectUrl = null;

const requestList = document.getElementById("request-list");
const totalCount = document.getElementById("total-count");
const errorCount = document.getElementById("error-count");
const liveStatus = document.getElementById("live-status");
const emptyState = document.getElementById("empty-state");
const details = document.getElementById("details");
const detailTitle = document.getElementById("detail-title");
const detailStatus = document.getElementById("detail-status");
const overviewGrid = document.getElementById("overview-grid");
const requestHeaders = document.getElementById("request-headers");
const requestBody = document.getElementById("request-body");
const responseHeaders = document.getElementById("response-headers");
const responseBody = document.getElementById("response-body");
const responseBodyPreviewShell = document.getElementById("response-body-preview-shell");
const searchInput = document.getElementById("search");
const clearSearchButton = document.getElementById("clear-search");
const requestBodyPrettify = document.getElementById("request-body-prettify");
const responseBodyPrettify = document.getElementById("response-body-prettify");
const responseBodyPreview = document.getElementById("response-body-preview");
const responseBodyPreviewToggleWrap = document.getElementById("response-body-preview-toggle-wrap");
const trafficFilterAll = document.getElementById("traffic-filter-all");
const trafficFilterApi = document.getElementById("traffic-filter-api");
const themeToggle = document.getElementById("theme-toggle");
const themeToggleLabel = document.getElementById("theme-toggle-label");
const themeToggleIcon = document.getElementById("theme-toggle-icon");

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("proxy-observer-theme", theme);
  themeToggleLabel.textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
  themeToggleIcon.textContent = theme === "dark" ? "☀" : "☾";
}

function formatJson(value) {
  if (!value) {
    return "";
  }

  if (typeof value === "string") {
    return value;
  }

  return JSON.stringify(value, null, 2);
}

function formatBody(value, prettify) {
  if (!prettify) {
    return formatJson(value);
  }

  if (!value) {
    return "";
  }

  if (typeof value === "object") {
    return JSON.stringify(value, null, 2);
  }

  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch (error) {
      return value;
    }
  }

  return String(value);
}

function normaliseEntry(entry) {
  if (entry.id) {
    return entry;
  }

  fallbackIdCounter += 1;
  return {
    ...entry,
    id: [
      entry.timestamp || "no-timestamp",
      entry.request?.method || "no-method",
      entry.request?.url || entry.upstream?.target || "no-url",
      fallbackIdCounter
    ].join("::")
  };
}

function summarisePath(entry) {
  return entry.request?.url || entry.upstream?.target || "/";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getStatusText(entry) {
  if (entry.type === "proxy_error") {
    return "Error";
  }

  return String(entry.upstream?.statusCode || "Pending");
}

function buildSearchText(entry) {
  return [
    entry.request?.method,
    entry.request?.url,
    entry.upstream?.target,
    entry.upstream?.statusCode,
    entry.durationMs,
    entry.error?.message,
    JSON.stringify(entry.request?.headers || {}),
    entry.request?.body,
    JSON.stringify(entry.upstream?.headers || {}),
    entry.upstream?.body,
    entry.upstream?.headers?.["content-type"]
  ]
    .filter((value) => value !== undefined && value !== null)
    .join(" ")
    .toLowerCase();
}

function getHeader(headers, name) {
  const value = headers?.[name] ?? headers?.[name.toLowerCase()] ?? headers?.[name.toUpperCase()];

  if (Array.isArray(value)) {
    return value[0] || "";
  }

  return String(value || "");
}

function getContentType(entry) {
  return getHeader(entry.upstream?.headers, "content-type").toLowerCase();
}

function getNormalizedContentType(entry) {
  return getContentType(entry).split(";")[0].trim();
}

function looksLikeApiRequest(entry) {
  const path = String(entry.request?.url || "").toLowerCase();
  const requestType = getHeader(entry.request?.headers, "content-type").toLowerCase();
  const responseType = getNormalizedContentType(entry);
  const extensionMatch = path.match(/\.([a-z0-9]+)(?:[?#]|$)/);
  const extension = extensionMatch ? extensionMatch[1] : "";
  const staticExtensions = new Set([
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "svg",
    "ico",
    "mp4",
    "webm",
    "mp3",
    "wav",
    "ogg",
    "pdf",
    "css",
    "js",
    "mjs",
    "woff",
    "woff2",
    "ttf",
    "map"
  ]);

  if (staticExtensions.has(extension)) {
    return false;
  }

  if (
    responseType.startsWith("image/") ||
    responseType.startsWith("video/") ||
    responseType.startsWith("audio/") ||
    responseType.includes("font/") ||
    responseType === "application/pdf"
  ) {
    return false;
  }

  return (
    path.includes("/api/") ||
    path.includes("/graphql") ||
    requestType.includes("json") ||
    requestType.includes("form") ||
    responseType.includes("json") ||
    responseType.includes("xml") ||
    responseType.startsWith("text/")
  );
}

function matchesTrafficFilter(entry) {
  if (state.trafficFilter === "api") {
    return looksLikeApiRequest(entry);
  }

  return true;
}

function base64ToBlob(base64, contentType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new Blob([bytes], { type: contentType || "application/octet-stream" });
}

function setPreviewMarkup(markup) {
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  responseBodyPreviewShell.innerHTML = markup;
}

function getResponsePreview(entry) {
  const contentType = getNormalizedContentType(entry);
  const bodyBase64 = entry.upstream?.bodyBase64;

  if (!bodyBase64 || !contentType) {
    return null;
  }

  const source = URL.createObjectURL(base64ToBlob(bodyBase64, contentType));
  previewObjectUrl = source;

  if (contentType.startsWith("image/")) {
    return {
      kind: "image",
      markup: `<img src="${source}" alt="Response preview" />`
    };
  }

  if (contentType.startsWith("video/")) {
    return {
      kind: "video",
      markup: `<video controls src="${source}"></video>`
    };
  }

  if (contentType.startsWith("audio/")) {
    return {
      kind: "audio",
      markup: `<audio controls src="${source}"></audio>`
    };
  }

  if (contentType.includes("application/pdf")) {
    return {
      kind: "pdf",
      markup: `<iframe src="${source}" title="PDF preview"></iframe>`
    };
  }

  return null;
}

function matchesQuery(entry, query) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return true;
  }

  return buildSearchText(entry).includes(normalizedQuery);
}

function renderList() {
  const filtered = state.entries.filter(
    (entry) => matchesTrafficFilter(entry) && matchesQuery(entry, state.query)
  );
  requestList.innerHTML = "";
  clearSearchButton.classList.toggle("hidden", state.query.trim().length === 0);
  trafficFilterAll.classList.toggle("active", state.trafficFilter === "all");
  trafficFilterApi.classList.toggle("active", state.trafficFilter === "api");

  totalCount.textContent = String(state.entries.length);
  errorCount.textContent = String(state.entries.filter((entry) => entry.type === "proxy_error").length);

  if (filtered.length === 0) {
    emptyState.classList.remove("hidden");
    details.classList.add("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  for (const entry of filtered) {
    const item = document.createElement("button");
    item.className = `request-item${state.selectedId === entry.id ? " active" : ""}`;
    item.type = "button";
    item.setAttribute("aria-pressed", state.selectedId === entry.id ? "true" : "false");
    item.innerHTML = `
      <span class="request-item-indicator" aria-hidden="true"></span>
      <div class="request-item-top">
        <span class="method-pill">${entry.request?.method || "N/A"}</span>
        <span class="status-pill${entry.type === "proxy_error" ? " error" : ""}">${getStatusText(entry)}</span>
      </div>
      <div class="request-item-bottom">
        <span class="request-path">${escapeHtml(summarisePath(entry))}</span>
      </div>
      <div class="request-item-bottom">
        <span class="request-meta">${entry.durationMs || 0} ms</span>
        <span class="request-meta request-time">${new Date(entry.timestamp).toLocaleTimeString()}</span>
      </div>
    `;
    item.addEventListener("click", () => {
      state.selectedId = entry.id;
      renderList();
      renderDetails();
    });
    requestList.appendChild(item);
  }

  if (!state.selectedId && filtered[0]) {
    state.selectedId = filtered[0].id;
  }

  renderDetails();
}

function renderDetails() {
  const entry = state.entries.find((item) => item.id === state.selectedId);
  if (!entry) {
    details.classList.add("hidden");
    setPreviewMarkup("");
    return;
  }

  details.classList.remove("hidden");
  detailTitle.textContent = `${entry.request?.method || "N/A"} ${summarisePath(entry)}`;
  detailStatus.textContent = getStatusText(entry);
  detailStatus.className = `status-pill${entry.type === "proxy_error" ? " error" : ""}`;

  const overview = [
    ["Request ID", entry.id || ""],
    ["Time", new Date(entry.timestamp).toLocaleString()],
    ["Duration", `${entry.durationMs || 0} ms`],
    ["Target", entry.upstream?.target || ""],
    ["Status", getStatusText(entry)],
    ["Error", entry.error?.message || "None"]
  ];

  overviewGrid.innerHTML = overview
    .map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`)
    .join("");

  requestHeaders.textContent = formatJson(entry.request?.headers);
  requestBody.textContent = formatBody(entry.request?.body, requestBodyPrettify.checked);
  responseHeaders.textContent = formatJson(entry.upstream?.headers || entry.error || {});

  const responsePreview = getResponsePreview(entry);
  const showPreview = Boolean(responsePreview && responseBodyPreview.checked);

  responseBodyPreviewToggleWrap.classList.toggle("hidden", !responsePreview);
  responseBodyPreviewShell.classList.toggle("hidden", !showPreview);
  responseBody.classList.toggle("hidden", showPreview);

  if (showPreview) {
    setPreviewMarkup(responsePreview.markup);
  } else {
    setPreviewMarkup("");
  }

  responseBody.textContent = formatBody(
    entry.upstream?.body || entry.error?.message || "",
    responseBodyPrettify.checked
  );
}

function upsertEntry(entry) {
  const normalisedEntry = normaliseEntry(entry);
  const existingIndex = state.entries.findIndex((item) => item.id === normalisedEntry.id);
  if (existingIndex >= 0) {
    state.entries[existingIndex] = normalisedEntry;
  } else {
    state.entries.unshift(normalisedEntry);
  }

  state.entries = state.entries.slice(0, 200);
  renderList();
}

searchInput.addEventListener("input", (event) => {
  state.query = event.target.value;
  renderList();
});

clearSearchButton.addEventListener("click", () => {
  state.query = "";
  searchInput.value = "";
  renderList();
  searchInput.focus();
});

trafficFilterAll.addEventListener("click", () => {
  state.trafficFilter = "all";
  renderList();
});

trafficFilterApi.addEventListener("click", () => {
  state.trafficFilter = "api";
  renderList();
});

themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
});

requestBodyPrettify.addEventListener("change", () => {
  renderDetails();
});

responseBodyPrettify.addEventListener("change", () => {
  renderDetails();
});

responseBodyPreview.addEventListener("change", () => {
  renderDetails();
});

const events = new EventSource("/events");
events.addEventListener("bootstrap", (event) => {
  const entries = JSON.parse(event.data);
  state.entries = entries.reverse().map(normaliseEntry);
  renderList();
});

events.addEventListener("log", (event) => {
  const entry = JSON.parse(event.data);
  upsertEntry(entry);
});

events.onerror = () => {
  liveStatus.textContent = "Reconnecting";
};

events.onopen = () => {
  liveStatus.textContent = "Connected";
};

applyTheme(document.documentElement.dataset.theme || "light");
