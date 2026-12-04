const PRIMARY = "wss://nexura.tails1154.com/ws";
const ENDPOINTS = "https://cdn.jsdelivr.net/gh/tails1154/nexura@main/endpoints.txt";
let socket;
let activeEndpoint;

const $ = (id) => document.getElementById(id);
const setConnection = (label, endpoint = "") => { $("connection-label").textContent = label; $("endpoint-label").textContent = endpoint; };

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => registration.unregister());
  }).catch(() => {});
}

function endpointValue(line) {
  line = line.trim();
  if (!line || line.startsWith("#")) return null;
  if (!line.includes("://")) line = `wss://${line}`;
  line = line.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
  return line.endsWith("/ws") ? line : `${line.replace(/\/$/, "")}/ws`;
}

async function endpoints() {
  try {
    const response = await fetch(ENDPOINTS, { cache: "no-store" });
    if (!response.ok) return [];
    return (await response.text()).split(/\r?\n/).map(endpointValue).filter(Boolean);
  } catch { return []; }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { ws.close(); reject(new Error("timeout")); }, 4500);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(ws); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("connection failed")); }, { once: true });
  });
}

async function connectNexura() {
  const candidates = [PRIMARY, ...(await endpoints())].filter((v, i, a) => a.indexOf(v) === i);
  for (const url of candidates) {
    try {
      socket = await connect(url);
      activeEndpoint = url;
      setConnection("Connected", url.replace(/^wss?:\/\//, ""));
      socket.addEventListener("message", (event) => handleServerMessage(String(event.data)));
      socket.addEventListener("close", () => setConnection("Disconnected", "retry to reconnect"));
      return;
    } catch { /* Try the next endpoint. */ }
  }
  $("fatal").hidden = false;
  setConnection("Unavailable", "no endpoint worked");
}

function sendGet(url) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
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
    return new URL(value, `${connectedHttpBase()}/`).toString();
  } catch {
    return `${connectedHttpBase()}/${String(value).replace(/^\//, "")}`;
  }
}

function handleServerMessage(raw) {
  const body = raw.split(/\r?\n\r?\n/)[1] || raw;
  try {
    const message = JSON.parse(body);
    if (message.proxy_url) {
      const frame = document.createElement("iframe");
      frame.title = "Private browser";
      frame.src = resolveServerUrl(message.proxy_url);
      $("browser-stage").replaceChildren(frame);
    }
    if (message.html) $("browser-stage").innerHTML = message.html;
    if (message.message) addChatMessage(message.message);
  } catch {
    if (raw.includes("nexura://chat")) showApp("chat");
  }
}

function addChatMessage(text) {
  const item = document.createElement("div"); item.className = "message"; item.textContent = text; $("chat-log").append(item);
}

function showApp(app) {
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
connectNexura();
