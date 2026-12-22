# Sihirli Matematik — Alan ve Çevre Oyunu

İki işaret parmağıyla kameraya dikdörtgen çizip istenen alan ve çevreyi bulma oyunu.
Tarayıcıda çalışır; el takibi MediaPipe ile cihazın kendisinde yapılır.

## Seviyeler

Oyun kendiliğinden ilerler; her seviyede 3 görev vardır ve görevler her seferinde karışık gelir.

| Seviye | Hedef | Not |
|---|---|---|
| 1 · Alan | Yalnızca alan | Kenarlar en çok 4 birim |
| 2 · Çevre | Yalnızca çevre | Kenarlar en çok 4 birim |
| 3 · Alan + Çevre | İkisi birden | Küçük dikdörtgenler (alan ≤ 10) |
| 4 · Usta | İkisi birden | Büyük dikdörtgenler; alttaki canlı sayılar gizli, çocuk kendisi sayar |

- 4. seviye bitince oyun 1. seviyeden yeniden başlar.
- Şekil 2,5 saniye sabit tutulunca cevap kontrol edilir (`HOLD_DURATION`); soru için süre sınırı yoktur.
- 90 saniye kameraya el gösterilmezse yeni oyuncu var sayılır ve oyun başa döner.
- Belirli bir seviyeden başlatmak için adresin sonuna `?seviye=3` ekleyin (ör. `http://localhost:8000/?seviye=3`).
- Görev sayısı, süreler ve seviyeler `script.js` başındaki `TASKS_PER_LEVEL`, `IDLE_RESET_MS` ve `LEVELS` ile değiştirilebilir.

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
./start_web_game.sh --tani     # el algılama bilgileri ekranda
```

Mac'te varsayılan tarayıcıda açılır.

## Dosyalar

| Dosya | Görevi |
|---|---|
| `index.html`, `script.js`, `style.css` | Oyun |
| `hand_landmarker.task` | El takibi modeli (yerel) |
| `cevrimdisi_hazirla.py` | Çevrimdışı dosyaları indirir, bütünlüğünü doğrular |
| `sunucu.py` | Yerel web sunucusu (yalnızca bu bilgisayardan erişilir) |
| `pi_kamera.py` | Raspberry Pi kamera modülünü okur (`sunucu.py` kullanır) |
| `start_web_game.sh` | Sunucuyu ve tarayıcıyı başlatır |
| `kiosk_kur.sh` | Kiosk kurulumu / `--kaldir` ile kaldırma |
| `main.py` | Eski OpenCV (masaüstü) sürümü |

## Raspberry Pi kamera modülü (şerit kablolu)

Ek kurulum gerekmez. `sunucu.py` kamera modülünü `rpicam-vid` ile okuyup sayfaya verir; USB kamerayı
ise tarayıcı kendisi açar. Kamerayı aynı anda tek program kullanabilir: "Raspberry Pi kamerası açılamadı"
görürseniz kamerayı kullanan başka bir program ya da servis olup olmadığına bakın (`pgrep -a rpicam`).

## Sorun giderme

- **Kamera görüntüsü var ama parmaklarda mavi nokta yok**: `./start_web_game.sh --tani` ile açın; el sayısı, hız ve hata ekranda görünür. C ve G tuşları modeli işlemci (CPU) ya da ekran kartı (GPU) ile çalıştırır.
- **"Yapay zekâ modeli yüklenemedi"**: Çevrimdışı dosyalar yok ve internet de yok. İnternete bağlanıp `python3 cevrimdisi_hazirla.py` çalıştırın.
- **Açılışta oyun başlamıyor**: Masaüstü ortamı XDG otomatik başlatmayı desteklemiyor olabilir. `~/.config/labwc/autostart` (yeni Pi OS) dosyasına şu satırı ekleyin: `/bin/bash /oyunun/yolu/start_web_game.sh &`
- **Ekran bir süre sonra kararıyor**: Pi OS'te `sudo raspi-config` → Display Options → Screen Blanking → Kapalı.
