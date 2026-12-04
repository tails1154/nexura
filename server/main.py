import asyncio
import json
import logging
import os
from pathlib import Path
from aiohttp import ClientSession, ClientTimeout, WSMsgType, web

PORT = int(os.getenv("NEXURA_PORT", "5435"))
SCRAMJET_ORIGIN = os.getenv("SCRAMJET_ORIGIN", "http://127.0.0.1:4141").rstrip("/")
ROOT = Path(__file__).resolve().parent.parent
logging.basicConfig(level=logging.INFO, format="%(asctime)s [Nexura] %(levelname)s %(message)s")
logger = logging.getLogger("nexura")


async def health(_: web.Request) -> web.Response:
    logger.info("health check")
    return web.json_response({"status": "ok", "service": "nexura", "scramjet": SCRAMJET_ORIGIN})


async def static_file(request: web.Request) -> web.StreamResponse:
	name = request.match_info["name"]
	logger.info("static %s %s", request.method, name)
	allowed = {"launcher.svg", "index.html", "client.js", "styles.css", "endpoints.txt", "sw.js"}
	if name not in allowed:
		raise web.HTTPNotFound()
	response = web.FileResponse(ROOT / name)
	response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
	return response


async def index_file(_: web.Request) -> web.StreamResponse:
	response = web.FileResponse(ROOT / "index.html")
	response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
	return response


async def proxy_scramjet(request: web.Request) -> web.StreamResponse:
    path = request.path.removeprefix("/sj") or "/"
    target = f"{SCRAMJET_ORIGIN}{path}"
    if request.query_string:
        target += f"?{request.query_string}"
    logger.info("Scramjet proxy %s %s -> %s", request.method, request.path_qs, target)
    headers = {key: value for key, value in request.headers.items() if key.lower() not in {"host", "content-length"}}
    async with request.app["http"].request(request.method, target, headers=headers, data=await request.read(), allow_redirects=False) as upstream:
        body = await upstream.read()
        response_headers = {key: value for key, value in upstream.headers.items() if key.lower() not in {"content-length", "transfer-encoding", "connection"}}
        return web.Response(status=upstream.status, body=body, headers=response_headers)


async def proxy_scramjet_root(request: web.Request) -> web.StreamResponse:
    """Forward Scramjet's root-relative HTML assets through Nexura."""
    target = f"{SCRAMJET_ORIGIN}{request.path}"
    if request.query_string:
        target += f"?{request.query_string}"
    logger.info("Scramjet root asset %s %s -> %s", request.method, request.path_qs, target)
    headers = {key: value for key, value in request.headers.items() if key.lower() not in {"host", "content-length"}}
    async with request.app["http"].request(request.method, target, headers=headers, data=await request.read(), allow_redirects=False) as upstream:
        body = await upstream.read()
        response_headers = {key: value for key, value in upstream.headers.items() if key.lower() not in {"content-length", "transfer-encoding", "connection"}}
        return web.Response(status=upstream.status, body=body, headers=response_headers)


async def socket_handler(request: web.Request) -> web.WebSocketResponse:
    logger.info("WebSocket connect from %s", request.remote)
    websocket = web.WebSocketResponse(heartbeat=25)
    await websocket.prepare(request)
    async for message in websocket:
        if message.type != WSMsgType.TEXT:
            continue
        text = message.data.strip()
        logger.info("WebSocket frame from %s: %s", request.remote, text[:500])
        if text.startswith("CHAT "):
            logger.info("chat message from %s", request.remote)
            await websocket.send_str("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n" + json.dumps({"message": f"Nexura: {text[5:] }"}))
            continue
        first_line = text.splitlines()[0] if text else ""
        if first_line.startswith("GET "):
            target = first_line[4:].split(" ", 1)[0]
            if target == "nexura://chat":
                logger.info("internal route %s", target)
                payload = {"html": '<div class="chat-card"><p class="eyebrow">NEXURA://CHAT</p><h2>Live chat</h2><p>Connected to the Nexura service.</p></div>'}
            else:
                from urllib.parse import quote

                logger.info("browser route %s via Scramjet", target)
                payload = {"proxy_url": f"/sj/?goto={quote(target, safe='')}"}
            await websocket.send_str("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n" + json.dumps(payload))
        else:
            logger.warning("unknown WebSocket command from %s", request.remote)
            await websocket.send_str("HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\n\r\n" + json.dumps({"error": "Use GET or CHAT"}))
    logger.info("WebSocket closed for %s", request.remote)
    return websocket


async def create_app() -> web.Application:
    app = web.Application(client_max_size=8 * 1024 * 1024)
    app["http"] = ClientSession(timeout=ClientTimeout(total=30))
    app.router.add_get("/health", health)
    app.router.add_get("/ws", socket_handler)
    app.router.add_get("/", index_file)
    app.router.add_get("/{name:launcher\\.svg|index\\.html|client\\.js|styles\\.css|endpoints\\.txt|sw\\.js}", static_file)
    app.router.add_route("*", "/sj/{path:.*}", proxy_scramjet)
    app.router.add_route("*", "/{path:.*}", proxy_scramjet_root)
    return app


async def main() -> None:
    app = await create_app()
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", PORT)
    await site.start()
    logger.info("listening on 127.0.0.1:%s; Scramjet upstream: %s", PORT, SCRAMJET_ORIGIN)
    try:
        await asyncio.Event().wait()
    finally:
        await app["http"].close()
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(main())
