# Nexura

Nexura is a small privacy-focused browser workspace. The client is loaded by `launcher.svg`; the server is a WebSocket gateway with a transparent `/sj` reverse proxy for the existing Scramjet instance.

## Layout

- `launcher.svg` — CDN entrypoint
- `index.html`, `client.js`, `styles.css` — glossy client OS
- `server/` — Python WebSocket gateway and `/sj` proxy
- `server/nexura.service` — systemd user service for port `5435`
- `endpoints.txt` — fallback WebSocket endpoints, one per line

Set `SCRAMJET_ORIGIN` if the local Scramjet service is not on `http://127.0.0.1:4141`.
