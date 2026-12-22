#!/bin/bash
# Sihirli Matematik oyununu başlatır.
#   ./start_web_game.sh            Linux/Raspberry Pi'de tam ekran kiosk modu
#   ./start_web_game.sh --pencere  Kiosk yerine normal pencere (deneme için)
# Kiosk modundan çıkmak için: Alt+F4

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR" || { echo "Proje klasoru bulunamadi!"; exit 1; }

KIOSK=1
[[ "$1" == "--pencere" ]] && KIOSK=0

echo "--- SIHIRLI MATEMATIK OYUNU BASLATILIYOR ---"

if [[ ! -f vendor/mediapipe/vision_bundle.js ]]; then
    echo "UYARI: Cevrimdisi dosyalar yok, internet gerekecek."
    echo "       Internetsiz calismasi icin bir kez: python3 cevrimdisi_hazirla.py"
fi

# Bos port bul. Dolu portu fark etmezsek tarayici oradaki baska (or. eski) oyunu acar.
port_dolu() {
    python3 -c "import socket,sys; s=socket.socket(); s.settimeout(1); sys.exit(s.connect_ex(('127.0.0.1', $1)))"
}
PORT=8000
while port_dolu $PORT; do
    echo "Port $PORT dolu, bir sonraki deneniyor..."
    ((PORT++))
done

python3 sunucu.py $PORT &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null' EXIT

# Sunucu hazir olana kadar bekle (en fazla ~5 sn)
for _ in $(seq 1 25); do
    python3 -c "import urllib.request; urllib.request.urlopen('http://localhost:$PORT/', timeout=1)" 2>/dev/null && break
    sleep 0.2
done

URL="http://localhost:$PORT/"

if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    echo "Linux tespit edildi, Chromium baslatiliyor..."

    if command -v chromium-browser >/dev/null 2>&1; then
        CHROMIUM=chromium-browser
    else
        CHROMIUM=chromium
    fi

    FLAGS=(
        --autoplay-policy=no-user-gesture-required
        --check-for-update-interval=31536000
        --noerrdialogs
        --disable-infobars
        --disable-session-crashed-bubble
        --no-first-run
        --password-store=basic
    )

    # Raspberry Pi kamera modulu (serit kablolu) Chromium'a PipeWire uzerinden dogrudan ulasir.
    # Paket yalnizca bu kamera icin kurulur; USB kamerada bu ayara gerek yok.
    # rpicam-vid calisiyorsa kamerayi baska bir program tutuyordur ve dogrudan erisim takilir;
    # o zaman PipeWire kapatilir, varsa o programin sanal kamerasi (v4l2loopback) kullanilir.
    if pgrep -x rpicam-vid >/dev/null 2>&1; then
        echo "UYARI: Kamerayi baska bir program (rpicam-vid) kullaniyor, sanal kamera denenecek."
        FLAGS+=(--disable-features=Translate,WebRtcPipeWireCamera)
    elif dpkg -s libspa-0.2-libcamera >/dev/null 2>&1; then
        echo "Kameraya dogrudan (PipeWire) erisilecek."
        FLAGS+=(--disable-features=Translate --enable-features=WebRtcPipeWireCamera)
    else
        FLAGS+=(--disable-features=Translate)
    fi

    if [[ $KIOSK -eq 1 ]]; then
        # Ekran koruyucu / ekran kararmasini kapat (X11; Wayland'de komut yoksa sessizce gecer)
        if command -v xset >/dev/null 2>&1; then
            xset s off -dpms s noblank 2>/dev/null
        fi
        # Kamera izni sorusunu otomatik onayla: kiosk'ta dokunacak kimse yok.
        # Not: bu bayrak bu tarayici oturumundaki TUM izin sorularini onaylar; bu yuzden
        # yalnizca kiosk modunda ve yalnizca yerel oyun adresiyle kullaniliyor.
        FLAGS+=(--kiosk --incognito --use-fake-ui-for-media-stream "${URL}?kiosk=1")
    else
        FLAGS+=(--app="$URL")
    fi

    "$CHROMIUM" "${FLAGS[@]}"
elif [[ "$OSTYPE" == "darwin"* ]]; then
    open "$URL"
    wait $SERVER_PID
else
    xdg-open "$URL"
    wait $SERVER_PID
fi
