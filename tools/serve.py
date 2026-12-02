#!/usr/bin/env python3
"""Serve the site locally the way Netlify does.

    python tools/serve.py            # http://localhost:8888
    python tools/serve.py 5173       # another port

No dependencies, no build step — just static files with the /staff redirect.
"""
import http.server
import os
import socketserver
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8888


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        path = self.path.split("?")[0]
        # Same rewrite as netlify.toml: /staff and anything under it.
        if path == "/staff" or path.startswith("/staff/"):
            self.path = "/staff.html"
        return super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), Handler) as httpd:
        print(f"Naffa Tennis Academy on http://localhost:{PORT}")
        print("  customer  http://localhost:%d/" % PORT)
        print("  staff     http://localhost:%d/staff" % PORT)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
