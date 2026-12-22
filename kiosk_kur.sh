#!/bin/bash
# Raspberry Pi'yi oyun kiosku olarak hazırlar:
#   1) Çevrimdışı dosyaları indirir (internet gerekir, yalnızca ilk sefer)
#   2) Masaüstü açılınca oyunun kendiliğinden başlamasını ayarlar
#
#   ./kiosk_kur.sh          kur
#   ./kiosk_kur.sh --kaldir otomatik başlatmayı kaldır

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
AUTOSTART_DIR="$HOME/.config/autostart"
DESKTOP_FILE="$AUTOSTART_DIR/sihirli-matematik.desktop"

if [[ "$1" == "--kaldir" ]]; then
    rm -f "$DESKTOP_FILE"
    echo "Otomatik baslatma kaldirildi."
    exit 0
fi

echo "1/2 Cevrimdisi dosyalar hazirlaniyor..."
if ! python3 "$SCRIPT_DIR/cevrimdisi_hazirla.py"; then
    echo "Cevrimdisi dosyalar eksik. Internete baglanip bu betigi tekrar calistirin."
    echo "(Otomatik baslatma yine de kuruluyor; oyun internet varsa calisir.)"
fi

echo "2/2 Otomatik baslatma ayarlaniyor..."
chmod +x "$SCRIPT_DIR/start_web_game.sh"
mkdir -p "$AUTOSTART_DIR"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Sihirli Matematik
Comment=Kamerayla oynanan matematik oyunlari (kiosk)
Exec=/bin/bash "$SCRIPT_DIR/start_web_game.sh"
X-GNOME-Autostart-enabled=true
EOF

echo ""
echo "Tamam! Pi yeniden baslayinca oyun tam ekran acilacak."
echo "  Simdi denemek icin:     ./start_web_game.sh"
echo "  Kiosk'tan cikmak icin:  Alt+F4"
echo "  Kaldirmak icin:         ./kiosk_kur.sh --kaldir"
