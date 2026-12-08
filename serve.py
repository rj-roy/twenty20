#!/usr/bin/env python3
"""Tiny zero-dependency static server for the 20·20·20 timer.

Usage:
    python3 serve.py            # http://localhost:8080
    python3 serve.py -p 9000    # custom port
    python3 serve.py --open     # open the browser too

Why a server? Service workers (offline mode + notifications) require a
secure context: https:// or http://localhost. Opening index.html directly
from disk works for the timer, but not for install/offline/notifications.
"""
from __future__ import annotations

import argparse
import functools
import http.server
import socket
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".json": "application/json",
    }

    def end_headers(self):
        # Always serve fresh files while developing.
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Service-Worker-Allowed", "/")
        super().end_headers()

    def log_message(self, fmt, *args):  # quiet-ish logging
        if args and str(args[0]).startswith(("4", "5")):
            super().log_message(fmt, *args)


def lan_ip() -> str | None:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve the 20·20·20 timer locally.")
    parser.add_argument("-p", "--port", type=int, default=8080, help="port (default 8080)")
    parser.add_argument("--open", action="store_true", help="open the app in your browser")
    args = parser.parse_args()

    handler = functools.partial(Handler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(("0.0.0.0", args.port), handler)
    url = f"http://localhost:{args.port}/"

    print("\n  20·20·20 timer is running")
    print(f"  Local:   {url}")
    ip = lan_ip()
    if ip:
        print(f"  Network: http://{ip}:{args.port}/")
        print("           (phone must be on the same Wi-Fi; notifications need HTTPS)")
    print("\n  Press Ctrl+C to stop.\n")

    if args.open:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
