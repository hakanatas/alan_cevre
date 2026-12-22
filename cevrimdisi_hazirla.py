#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Oyunun internetsiz çalışması için gereken dosyaları vendor/ klasörüne indirir.
İnternet bağlantısı varken BİR KEZ çalıştırmak yeterlidir:

    python3 cevrimdisi_hazirla.py

İndirilenler:
  vendor/mediapipe/vision_bundle.js   MediaPipe Tasks Vision (JS)
  vendor/mediapipe/wasm/*             MediaPipe WebAssembly dosyaları
  vendor/fonts/outfit.css + *.woff2   Outfit yazı tipi
(El modeli hand_landmarker.task zaten repoda.)
"""
import base64
import hashlib
import json
import os
import re
import sys
import urllib.request

MP_VERSION = "0.10.0"  # script.js içindeki sürümle aynı olmalı
PKG = f"@mediapipe/tasks-vision@{MP_VERSION}"
CDN = os.environ.get("CDN_BASE", "https://cdn.jsdelivr.net/npm")
DATA_API = os.environ.get("DATA_API_BASE", "https://data.jsdelivr.com/v1")
FONTS_CSS = os.environ.get(
    "FONTS_CSS_URL",
    "https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;800&display=swap",
)
# Google Fonts, woff2 dosyalarını yalnızca modern tarayıcılara verir
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"

ROOT = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.join(ROOT, "vendor")
MP_DIR = os.path.join(VENDOR, "mediapipe")
FONT_DIR = os.path.join(VENDOR, "fonts")

# Dosya listesi alınamazsa kullanılacak bilinen WASM dosyaları
KNOWN_WASM = [
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
    "vision_wasm_nosimd_internal.js",
    "vision_wasm_nosimd_internal.wasm",
]


def get(url, binary=True):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    return data if binary else data.decode("utf-8")


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)  # yarım kalan indirme bozuk dosya bırakmasın


def list_package_files():
    """jsDelivr'dan paket dosya listesini (ve sha256 özetlerini) alır."""
    for url in (
        f"{DATA_API}/packages/npm/{PKG}?structure=flat",
        f"{DATA_API}/package/npm/{PKG}/flat",
    ):
        try:
            files = json.loads(get(url, binary=False)).get("files", [])
            if files:
                return {f["name"].lstrip("/"): f.get("hash") for f in files}
        except Exception as e:
            print(f"  (dosya listesi alınamadı: {e})")
    return None


def check_hash(name, data, expected):
    if not expected:
        return
    actual = base64.b64encode(hashlib.sha256(data).digest()).decode()
    if actual != expected:
        raise RuntimeError(f"{name}: dosya bozuk indi (özet uyuşmuyor)")


def entry_file(pkg_json):
    for key in ("module", "browser", "main"):
        val = pkg_json.get(key)
        if isinstance(val, str):
            return val.lstrip("./")
    return "vision_bundle.js"


def fetch_mediapipe():
    print(f"MediaPipe {MP_VERSION} indiriliyor...")
    pkg_json = json.loads(get(f"{CDN}/{PKG}/package.json", binary=False))
    hashes = list_package_files() or {}

    entry = entry_file(pkg_json)
    data = get(f"{CDN}/{PKG}/{entry}")
    check_hash(entry, data, hashes.get(entry))
    # Sabit ad + .js uzantısı: her sunucu doğru MIME türüyle verir
    save(os.path.join(MP_DIR, "vision_bundle.js"), data)
    print(f"  ✓ {entry} → vendor/mediapipe/vision_bundle.js")

    wasm_files = [n for n in hashes if n.startswith("wasm/")] or [f"wasm/{n}" for n in KNOWN_WASM]
    for name in sorted(wasm_files):
        data = get(f"{CDN}/{PKG}/{name}")
        check_hash(name, data, hashes.get(name))
        save(os.path.join(MP_DIR, name), data)
        print(f"  ✓ {name} ({len(data) // 1024} KB)")


def fetch_fonts():
    print("Outfit yazı tipi indiriliyor...")
    css = get(FONTS_CSS, binary=False)
    urls = sorted(set(re.findall(r"url\((https?://[^)]+)\)", css)))
    for i, url in enumerate(urls):
        ext = os.path.splitext(url.split("?")[0])[1] or ".woff2"
        name = f"outfit-{i}{ext}"
        save(os.path.join(FONT_DIR, name), get(url))
        css = css.replace(url, name)
    save(os.path.join(FONT_DIR, "outfit.css"), css.encode("utf-8"))
    print(f"  ✓ {len(urls)} yazı tipi dosyası")


def main():
    ok = True
    try:
        fetch_mediapipe()
    except Exception as e:
        ok = False
        print(f"HATA: MediaPipe indirilemedi: {e}")
    try:
        fetch_fonts()
    except Exception as e:
        # Yazı tipi yalnızca görünüş; olmazsa sistem yazı tipi kullanılır
        print(f"UYARI: Yazı tipi indirilemedi ({e}); oyun sistem yazı tipiyle çalışır.")

    if not os.path.exists(os.path.join(ROOT, "hand_landmarker.task")):
        ok = False
        print("HATA: hand_landmarker.task bulunamadı (repoda olmalı).")

    if ok:
        print("\nTamam! Oyun artık internet olmadan da açılır.")
    else:
        print("\nBazı dosyalar indirilemedi; internet bağlantısını kontrol edip tekrar deneyin.")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
