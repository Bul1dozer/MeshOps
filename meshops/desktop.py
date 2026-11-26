from __future__ import annotations

import threading
import time
import urllib.request

import uvicorn
import webview

from .config import settings


def _serve(server: uvicorn.Server) -> None:
    server.run()


def main() -> None:
    if settings.is_remote_bind and not settings.access_token:
        raise RuntimeError("Remote binding requires MESHOPS_ACCESS_TOKEN.")
    config = uvicorn.Config("meshops.main:app", host=settings.bind_host, port=settings.port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=_serve, args=(server,), daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{settings.port}"
    for _ in range(60):
        try:
            request = urllib.request.Request(url + "/api/status", headers={"X-MeshOps-Token": settings.access_token} if settings.access_token else {})
            with urllib.request.urlopen(request, timeout=1) as response:
                if response.status == 200:
                    break
        except Exception:
            time.sleep(0.25)
    else:
        server.should_exit = True
        raise RuntimeError("MeshOps local service did not start. Review the Terminal output.")
    try:
        webview.create_window("MeshOps — Network Intelligence", url, width=1440, height=940, min_size=(980, 680))
        webview.start(debug=False)
    finally:
        server.should_exit = True
        thread.join(timeout=3)


if __name__ == "__main__":
    main()
