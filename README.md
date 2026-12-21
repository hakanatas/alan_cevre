# Sihirli Matematik — Alan ve Çevre Oyunu

İki işaret parmağıyla kameraya dikdörtgen çizip istenen alan ve çevreyi bulma oyunu.
Tarayıcıda çalışır; el takibi MediaPipe ile cihazın kendisinde yapılır.

## Raspberry Pi kiosk kurulumu (bir kez)

Pi internete bağlıyken:

```bash
chmod +x kiosk_kur.sh start_web_game.sh
./kiosk_kur.sh
```

Bu komut:
1. MediaPipe ve yazı tipi dosyalarını `vendor/` klasörüne indirir — bundan sonra **internet gerekmez**.
2. Pi açılınca oyunun tam ekran (kiosk) başlamasını ayarlar.

Sonra Pi'yi yeniden başlatın. Kiosk'tan çıkmak için **Alt+F4**.

## Elle başlatma

```bash
./start_web_game.sh            # tam ekran kiosk
./start_web_game.sh --pencere  # normal pencere (deneme için)
```

Mac'te varsayılan tarayıcıda açılır.

## Dosyalar

| Dosya | Görevi |
|---|---|
| `index.html`, `script.js`, `style.css` | Oyun |
| `hand_landmarker.task` | El takibi modeli (yerel) |
| `cevrimdisi_hazirla.py` | Çevrimdışı dosyaları indirir, bütünlüğünü doğrular |
| `sunucu.py` | Yerel web sunucusu (yalnızca bu bilgisayardan erişilir) |
| `start_web_game.sh` | Sunucuyu ve tarayıcıyı başlatır |
| `kiosk_kur.sh` | Kiosk kurulumu / `--kaldir` ile kaldırma |
| `main.py` | Eski OpenCV (masaüstü) sürümü |

## Sorun giderme

- **"Yapay zekâ modeli yüklenemedi"**: Çevrimdışı dosyalar yok ve internet de yok. İnternete bağlanıp `python3 cevrimdisi_hazirla.py` çalıştırın.
- **Açılışta oyun başlamıyor**: Masaüstü ortamı XDG otomatik başlatmayı desteklemiyor olabilir. `~/.config/labwc/autostart` (yeni Pi OS) dosyasına şu satırı ekleyin: `/bin/bash /oyunun/yolu/start_web_game.sh &`
- **Ekran bir süre sonra kararıyor**: Pi OS'te `sudo raspi-config` → Display Options → Screen Blanking → Kapalı.
