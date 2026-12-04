const PRIMARY = "wss://nexura.tails1154.com/ws";
const ENDPOINTS = "https://cdn.jsdelivr.net/gh/tails1154/nexura@main/endpoints.txt";
let socket;
let activeEndpoint;
const log = (...args) => console.log("[Nexura]", ...args);
const warn = (...args) => console.warn("[Nexura]", ...args);

const $ = (id) => document.getElementById(id);
const setConnection = (label, endpoint = "") => { $("connection-label").textContent = label; $("endpoint-label").textContent = endpoint; };

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    log("service workers found:", registrations.length);
    registrations.forEach((registration) => registration.unregister());
    if (registrations.length) log("unregistered stale service workers");
  }).catch((error) => warn("service-worker cleanup failed", error));
}

function endpointValue(line) {
  line = line.trim();
  if (!line || line.startsWith("#")) return null;
  if (!line.includes("://")) line = `wss://${line}`;
  line = line.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
  return line.endsWith("/ws") ? line : `${line.replace(/\/$/, "")}/ws`;
}

async function endpoints() {
  log("loading fallback endpoints", ENDPOINTS);
  try {
    const response = await fetch(ENDPOINTS, { cache: "no-store" });
    log("fallback endpoint response", response.status, response.statusText);
    if (!response.ok) return [];
    const values = (await response.text()).split(/\r?\n/).map(endpointValue).filter(Boolean);
    log("fallback endpoints parsed", values);
    return values;
  } catch (error) { warn("fallback endpoint load failed", error); return []; }
}

function connect(url) {
  log("trying WebSocket endpoint", url);
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { warn("WebSocket timeout", url); ws.close(); reject(new Error("timeout")); }, 4500);
    ws.addEventListener("open", () => { clearTimeout(timer); log("WebSocket open", url); resolve(ws); }, { once: true });
    ws.addEventListener("error", (event) => { clearTimeout(timer); warn("WebSocket error", url, event); reject(new Error("connection failed")); }, { once: true });
  });
}

async function connectNexura() {
  const candidates = [PRIMARY, ...(await endpoints())].filter((v, i, a) => a.indexOf(v) === i);
  log("endpoint candidates", candidates);
  for (const url of candidates) {
    try {
      socket = await connect(url);
      activeEndpoint = url;
      log("connected endpoint selected", activeEndpoint, "HTTP base:", connectedHttpBase());
      setConnection("Connected", url.replace(/^wss?:\/\//, ""));
      socket.addEventListener("message", (event) => handleServerMessage(String(event.data)));
      socket.addEventListener("close", (event) => { warn("WebSocket closed", event.code, event.reason); setConnection("Disconnected", "retry to reconnect"); });
      return;
    } catch (error) { warn("endpoint failed", url, error); }
  }
  warn("no endpoint worked");
  $("fatal").hidden = false;
  setConnection("Unavailable", "no endpoint worked");
}

function sendGet(url) {
  if (!socket || socket.readyState !== WebSocket.OPEN) { warn("cannot send GET; WebSocket is not open", url); return; }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !url.startsWith("nexura:")) url = `https://${url}`;
  log("sending GET", url);
  socket.send(`GET ${url}\r\nHost: nexura\r\n\r\n`);
}

function connectedHttpBase() {
  if (!activeEndpoint) return window.location.origin;
  const url = new URL(activeEndpoint);
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname = "";
  url.search = "";
  url.hash = "";
  return url.origin;
}

function resolveServerUrl(value) {
  try {
    const resolved = new URL(value, `${connectedHttpBase()}/`).toString();
    log("resolved server URL", value, "→", resolved);
    return resolved;
  } catch {
    const resolved = `${connectedHttpBase()}/${String(value).replace(/^\//, "")}`;
    warn("URL resolution fallback", value, "→", resolved);
    return resolved;
  }
}

function handleServerMessage(raw) {
  log("received WebSocket frame", raw);
  const body = raw.split(/\r?\n\r?\n/)[1] || raw;
  try {
    const message = JSON.parse(body);
    if (message.proxy_url) {
      const frame = document.createElement("iframe");
      frame.title = "Private browser";
      frame.src = resolveServerUrl(message.proxy_url);
      log("loading browser frame", frame.src);
      frame.addEventListener("load", () => log("browser frame loaded", frame.src));
      frame.addEventListener("error", (event) => warn("browser frame failed", frame.src, event));
      $("browser-stage").replaceChildren(frame);
    }
    if (message.html) $("browser-stage").innerHTML = message.html;
    if (message.message) addChatMessage(message.message);
  } catch (error) {
    warn("non-JSON server frame", error);
    if (raw.includes("nexura://chat")) showApp("chat");
  }
}

function addChatMessage(text) {
  const item = document.createElement("div"); item.className = "message"; item.textContent = text; $("chat-log").append(item);
}

function showApp(app) {
  log("opening app", app);
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === app));
  document.querySelectorAll(".dock-item").forEach((item) => item.classList.toggle("active", item.dataset.app === app));
  $("page-title").textContent = app === "home" ? "Overview" : app === "browser" ? "Browser" : "Live chat";
}

document.querySelectorAll("[data-app]").forEach((item) => item.addEventListener("click", () => {
  const app = item.dataset.app; showApp(app); if (app === "chat") sendGet("nexura://chat");
}));
$("go").addEventListener("click", () => { const url = $("address").value.trim(); if (url) sendGet(url); });
$("address").addEventListener("keydown", (event) => { if (event.key === "Enter") $("go").click(); });
$("chat-form").addEventListener("submit", (event) => { event.preventDefault(); const text = $("chat-input").value.trim(); if (!text) return; addChatMessage(`You: ${text}`); socket?.send(`CHAT ${text}`); $("chat-input").value = ""; });
log("client boot", { origin: window.location.href, primary: PRIMARY });
connectNexura();
