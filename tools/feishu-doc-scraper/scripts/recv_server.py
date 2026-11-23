#!/usr/bin/env python3
"""Local sink for browser-extracted assets.

The browser page cannot write to disk, so it POSTs bytes here and this
process writes them into the output directory.

Usage:
    python -I recv_server.py <out_dir> [port]

Listens on 127.0.0.1 only. Handles CORS preflight and the
Access-Control-Allow-Private-Network header that Chrome requires for a
public page calling a loopback address.
"""

import http.server
import json
import os
import socketserver
import sys
import urllib.parse

OUT_DIR = sys.argv[1] if len(sys.argv) > 1 else "."
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8765
os.makedirs(OUT_DIR, exist_ok=True)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        query = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(query.query)
        raw_name = params.get("name", ["unnamed.bin"])[0]
        safe = "".join(c for c in raw_name if c.isalnum() or c in "._-") or "unnamed.bin"
        length = int(self.headers.get("Content-Length", 0))
        data = self.rfile.read(length)
        path = os.path.join(OUT_DIR, safe)
        with open(path, "wb") as fh:
            fh.write(data)
        sys.stderr.write("saved %-16s %d bytes\n" % (safe, len(data)))
        body = json.dumps({"ok": True, "name": safe, "bytes": len(data)}).encode()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    sys.stderr.write("receiving into %s on http://127.0.0.1:%d\n" % (os.path.abspath(OUT_DIR), PORT))
    Server(("127.0.0.1", PORT), Handler).serve_forever()
