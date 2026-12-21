#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Oyun için küçük yerel web sunucusu.
`python3 -m http.server` yerine kullanılır çünkü:
  - .wasm / .task / .mjs dosyalarını doğru MIME türüyle verir (eski Python sürümlerinde eksik)
  - yalnızca bu bilgisayardan (127.0.0.1) erişilebilir
  - önbelleği kapatır: dosya güncellenince tarayıcı eski sürümü göstermez

Kullanım: python3 sunucu.py [PORT]
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
        ".task": "application/octet-stream",
        ".woff2": "font/woff2",
        ".css": "text/css",
        ".html": "text/html; charset=utf-8",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # kiosk'ta terminali istek kayıtlarıyla doldurma


def main():
    handler = functools.partial(Handler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as httpd:
        print(f"Sunucu: http://localhost:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
