# Sihirli Matematik — kamerayla oynanan 5. sınıf oyunları

Çocuklar ellerini kameraya göstererek oynar; klavye ve fare gerekmez.
Tarayıcıda çalışır; el takibi MediaPipe ile cihazın kendisinde yapılır, görüntü dışarı gönderilmez.

## Oyunlar

| Oyun | Konu | Nasıl oynanır |
|---|---|---|
| Alan ve Çevre | Dikdörtgenin alanı ve çevresi | İki işaret parmağı dikdörtgenin köşeleri olur |
| Açı Ustası | Açı çeşitleri, iletki, açı tahmini | İki işaret parmağı açının kolları olur |
| Kesir Yolu | Kesir, denk kesir, tam sayılı kesir, ondalık ve yüzde | Sayı doğrusunda yer parmakla gösterilir |
| Balon Çifti | Zihinden toplama, çıkarma, çarpma, bölme | İki balon aynı anda iki parmakla tutulur |
| Parmak Hesabı | Basamaklar, eksik sayı, işlem sırası, kare ve kalan | Cevap 1–10 parmak kaldırılarak gösterilir |

- Menüde bir oyunun üstünde parmağı 1,5 saniye tutmak oyunu açar. Oyundan çıkmak için parmak sol üstteki **Menü** üstünde tutulur.
- Cevap sabit tutulunca halka dolar ve kontrol edilir (balonda 1,8, ötekilerde 2,5 saniye). Soru için süre sınırı yoktur.
- Yeni oyunlarda yanlış cevapta ne yapıldığı söylenir, ikinci yanlıştan sonra ipucu çıkar. Sonda ilk denemede doğru sayısı yıldızla gösterilir.
- 90 saniye el görünmezse menüye dönülür.
- Belirli bir oyun ve seviyeyi açmak için: `http://localhost:8000/?oyun=kesir&seviye=2` (`aci`, `kesir`, `balon`, `parmak`).

Yeni oyunların soruları ve tutma süresi (`tut`) `oyunlar/` klasöründeki kendi dosyalarında, ortak süreler `oyunlar.js` başındadır.

## Alan ve Çevre seviyeleri

Oyun kendiliğinden ilerler; her seviyede 3 görev vardır ve görevler her seferinde karışık gelir.

| Seviye | Hedef | Not |
|---|---|---|
| 1 · Alan | Yalnızca alan | Kenarlar en çok 4 birim |
| 2 · Çevre | Yalnızca çevre | Kenarlar en çok 4 birim |
| 3 · Alan + Çevre | İkisi birden | Küçük dikdörtgenler (alan ≤ 10) |
| 4 · Usta | İkisi birden | Büyük dikdörtgenler; alttaki canlı sayılar gizli, çocuk kendisi sayar |

- 4. seviye bitince oyun 1. seviyeden yeniden başlar.
- Şekil 2,5 saniye sabit tutulunca cevap kontrol edilir (`HOLD_DURATION`); soru için süre sınırı yoktur.
- 90 saniye kameraya el gösterilmezse yeni oyuncu var sayılır: menüden açıldıysa menüye, doğrudan açıldıysa oyunun başına dönülür.
- Belirli bir seviyeden başlatmak için `http://localhost:8000/alan.html?seviye=3` adresini açın.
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
| `index.html`, `oyunlar.js`, `oyunlar.css` | Oyun menüsü ve yeni oyunların ortak kabuğu |
| `oyunlar/` | Yeni oyunların her biri (sorular, çizim, cevap okuma) |
| `alan.html`, `script.js`, `style.css` | Alan ve Çevre oyunu |
| `kamera.js` | Ortak kamera, el takibi ve ses |
| `fonts/` | Menü ve yeni oyunların yazı tipleri (açık lisanslı, çevrimdışı) |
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
