#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Oyun için küçük yerel web sunucusu.
`python3 -m http.server` yerine kullanılır çünkü:
  - .wasm / .task / .mjs dosyalarını doğru MIME türüyle verir (eski Python sürümlerinde eksik)
  - yalnızca bu bilgisayardan (127.0.0.1) erişilebilir
  - Raspberry Pi kamera modülünün görüntüsünü sayfaya verir (pi_kamera.py)
  - önbelleği kapatır: dosya güncellenince tarayıcı eski sürümü göstermez

Kullanım: python3 sunucu.py [PORT]
"""
import functools
import http.server
import json
import os
import signal
import sys
from urllib.parse import parse_qs, urlsplit

from pi_kamera import PiCamera

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.dirname(os.path.abspath(__file__))

camera = PiCamera()


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"      # her kare için yeni bağlantı açılmasın
    disable_nagle_algorithm = True     # küçük paketler bekletilmesin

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

    def do_GET(self):
        url = urlsplit(self.path)
        if not url.path.startswith("/kamera/"):
            return super().do_GET()
        # Kamera görüntüsünü yalnızca oyunun kendi sayfası alabilsin, başka siteler değil
        host = self.headers.get("Host", "").rsplit(":", 1)[0]
        if host not in ("localhost", "127.0.0.1") or self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.reply(403, b"", "text/plain")
        if url.path == "/kamera/bilgi":
            body = json.dumps({"pi": camera.available()}).encode()
            return self.reply(200, body, "application/json")
        if url.path == "/kamera/kare":
            try:
                after = int(parse_qs(url.query).get("sonra", ["0"])[0])
                seq, frame = camera.next_frame(after)
            except (RuntimeError, OSError, ValueError) as e:
                return self.reply(503, str(e).encode(), "text/plain; charset=utf-8")
            return self.reply(200, frame, "image/jpeg", {"X-Kare": str(seq)})
        self.reply(404, b"", "text/plain")

    def reply(self, status, body, content_type, headers=None):
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True  # sayfa kapandı

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # kiosk'ta terminali istek kayıtlarıyla doldurma


def main():
    # Betik sunucuyu kapatınca (SIGTERM) kamera da bırakılsın
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    handler = functools.partial(Handler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as httpd:
        print(f"Sunucu: http://localhost:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            camera.close()


if __name__ == "__main__":
    main()
