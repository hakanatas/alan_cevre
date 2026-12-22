// Bütün oyunların ortak altyapısı: kamera, el takibi, ses ve tanı modu.
// Oyunlar openHands() ile başlatır, her ekran karesinde detect() çağırır, sonucu hands.results'tan okur.

export const PARAMS = new URLSearchParams(location.search);

// Oyunlar arası geçişte korunan ayarlar (kiosk, tanı modu, işlemci seçimi)
export function pageUrl(page, extra = {}) {
    const p = new URLSearchParams(extra);
    for (const k of ["kiosk", "tani", "islemci"]) if (PARAMS.has(k)) p.set(k, PARAMS.get(k));
    return p.size ? `${page}?${p}` : page;
}

// MediaPipe Tasks Vision kaynakları: önce yerel kopya (cevrimdisi_hazirla.py ile indirilir,
// internetsiz çalışır), yoksa CDN. JS ve WASM aynı sürümde olmalı; sürümü değiştirirsen
// cevrimdisi_hazirla.py içindeki MP_VERSION'ı da güncelle.
const MP_VERSION = "0.10.0";
const MP_SOURCES = [
    { name: "yerel", bundle: "./vendor/mediapipe/vision_bundle.js", wasm: "./vendor/mediapipe/wasm" },
    {
        name: "CDN",
        bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`,
        wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`,
    },
];

const FRAME_TIMEOUT_MS = 6000;     // kamera açıldıktan sonra ilk kare için en uzun bekleme
const SLOW_CAMERA_MS = 5000;       // bu süreden sonra ekranda neyin beklendiği yazılır
const TIP_EXTEND = 0.42;           // model ucu parmağın etli kısmının ortasına koyar; gerçek uç son boğumun ~%42 ilerisi (fotoğrafta ölçüldü)
const LOCAL_MODEL = "hand_landmarker.task"; // repodaki model: çevrimdışı çalışır, 7.8 MB indirme yok

// --- DURUM ---
export const hands = {
    results: null,          // MediaPipe sonucu: { landmarks: [...] }
    width: 0,               // kamera karesinin boyutu
    height: 0,
};
let video, frameCanvas, frameCtx;
let setStatus = () => {};   // yükleme ekranındaki alt satır
let onFail = () => {};      // (başlık, ayrıntı)
let handLandmarker = null;
let delegate = "GPU";
let lastFrameId = -1;
let piFrame = 0;            // Pi kamera modülü kullanılıyorsa son karenin numarası, yoksa 0

// --- MODEL ---
async function loadMediaPipe() {
    for (const src of MP_SOURCES) {
        try {
            const mod = await import(src.bundle);
            console.info(`MediaPipe kaynağı: ${src.name}`);
            return { ...src, mod };
        } catch (err) {
            console.warn(`MediaPipe ${src.name} kaynaktan yüklenemedi:`, err);
        }
    }
    throw new Error("MediaPipe hiçbir kaynaktan yüklenemedi");
}

async function createHandLandmarker() {
    const src = await loadMediaPipe();
    const { HandLandmarker, FilesetResolver } = src.mod;
    const vision = await FilesetResolver.forVisionTasks(src.wasm);
    const opts = (delegate) => ({
        baseOptions: { modelAssetPath: LOCAL_MODEL, delegate },
        runningMode: "VIDEO",
        numHands: 2,
    });
    delegate = chooseDelegate();
    try {
        handLandmarker = await HandLandmarker.createFromOptions(vision, opts(delegate));
    } catch (err) {
        if (delegate === "CPU") throw err;
        console.warn("GPU ile açılamadı, CPU'ya geçiliyor:", err);
        delegate = "CPU";
        handLandmarker = await HandLandmarker.createFromOptions(vision, opts(delegate));
    }
    console.info(`El modeli: ${delegate}, ekran kartı: ${gpuName()}`);
}

function gpuName() {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "WebGL yok";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
}

// Raspberry Pi'nin ekran kartında (V3D) model hatasız başlasa da el bulamayabiliyor; orada CPU kullan.
// ?islemci=gpu ya da ?islemci=cpu ile elle seçilebilir.
function chooseDelegate() {
    const wanted = PARAMS.get("islemci")?.toUpperCase();
    if (wanted === "GPU" || wanted === "CPU") return wanted;
    return /V3D|VideoCore|Broadcom/i.test(gpuName()) ? "CPU" : "GPU";
}

// --- Tanı modu (?tani=1): el algılama neden çalışmıyor sorusunu ekranda yanıtlar ---
const diag = { frames: 0, withHands: 0, ms: 0, since: 0, error: "" };
let diagEl = null;

export function startDiagnostics(parent) {
    diagEl = document.createElement("pre");
    diagEl.id = "tani";
    parent.appendChild(diagEl);
    const gpu = gpuName();
    diag.since = performance.now();
    setInterval(() => {
        const now = performance.now();
        const n = diag.frames;
        diagEl.textContent = [
            `İşlemci  : ${delegate}   (değiştir: C = CPU, G = GPU)`,
            `Kart     : ${gpu}`,
            `Görüntü  : ${hands.width}x${hands.height}`,
            `Hız      : ${(n / ((now - diag.since) / 1000)).toFixed(1)} kare/sn, ${n ? (diag.ms / n).toFixed(0) : "-"} ms`,
            `El       : ${hands.results?.landmarks?.length ?? 0}   (son saniyede ${diag.withHands}/${n} karede)`,
            `Hata     : ${diag.error || "yok"}`,
        ].join("\n");
        Object.assign(diag, { frames: 0, withHands: 0, ms: 0, since: now });
    }, 1000);
    window.addEventListener("keydown", (e) => {
        const choice = { c: "cpu", g: "gpu" }[e.key.toLowerCase()];
        if (!choice) return;
        PARAMS.set("islemci", choice);
        location.search = PARAMS;
    });
}

// Kamerayı açar ve ilk kare gelene kadar bekler; kare gelmezse kamerayı bırakıp hata verir
async function openCamera(videoConstraints) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
    const label = stream.getVideoTracks()[0]?.label || "adsız kamera";
    console.info(`Kamera: ${label}`);
    setStatus(`Görüntü bekleniyor: ${label}`);

    let timer;
    try {
        await new Promise((resolve, reject) => {
            video.addEventListener("loadeddata", resolve, { once: true });
            timer = setTimeout(() => {
                const err = new Error(label);
                err.name = "NoFramesError";
                reject(err);
            }, FRAME_TIMEOUT_MS);
            video.srcObject = stream;
            video.play().catch(reject); // gizli videoda otomatik oynatmaya güvenme
        });
    } catch (err) {
        stream.getTracks().forEach((t) => t.stop());
        video.srcObject = null;
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

// Raspberry Pi'de görüntü vermeyen video aygıtları da kamera gibi listelenebilir;
// görüntü veren ilk kamerayı bulana kadar sırayla dene
async function openWorkingCamera() {
    const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
    let firstError;
    try {
        return await openCamera(size);
    } catch (err) {
        if (err.name === "NotAllowedError" || err.name === "NotFoundError") throw err;
        firstError = err;
    }

    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    console.warn("İlk kamera açılamadı:", firstError, "Bulunanlar:", cameras.map((c) => c.label));
    for (const { deviceId, label } of cameras) {
        // Çözünürlük istenmiyor: bazı kameralar yalnızca kendi ayarında görüntü verir
        try {
            return await openCamera({ deviceId: { exact: deviceId } });
        } catch (err) {
            console.warn(`${label} açılamadı:`, err);
        }
    }
    throw firstError;
}

// --- Raspberry Pi kamera modülü (sunucu.py → rpicam-vid) ---
async function fetchPiFrame() {
    const res = await fetch(`/kamera/kare?sonra=${piFrame}`);
    if (!res.ok) throw new Error(await res.text());
    const bitmap = await createImageBitmap(await res.blob());
    if (frameCanvas.width !== bitmap.width || frameCanvas.height !== bitmap.height) {
        frameCanvas.width = bitmap.width;
        frameCanvas.height = bitmap.height;
    }
    frameCtx.drawImage(bitmap, 0, 0);
    bitmap.close();
    piFrame = Number(res.headers.get("X-Kare"));
}

// Kareleri birer birer ister; her istek o anki en yeni kareyi getirir, bu yüzden gecikme birikmez
async function runPiCamera() {
    let failures = 0;
    for (;;) {
        try {
            await fetchPiFrame();
            failures = 0;
        } catch (err) {
            console.warn("Pi kamerasından kare alınamadı:", err);
            if (++failures >= 10) return location.reload(); // kiosk'ta kendi kendine toparlansın
            await new Promise((r) => setTimeout(r, 1000));
        }
    }
}

// Kamera modülü varsa açar. Yoksa (Mac, USB kamera, GitHub Pages) false döner.
async function openPiCamera() {
    const info = await fetch("/kamera/bilgi").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!info?.pi) return false;
    setStatus("Raspberry Pi kamerası açılıyor");
    await fetchPiFrame();
    runPiCamera();
    return true;
}

async function enableCam() {
    let piError = null;
    try {
        if (await openPiCamera()) return;
    } catch (err) {
        console.warn("Pi kamerası açılamadı, tarayıcı kamerası deneniyor:", err);
        piError = err;
    }
    try {
        await enableBrowserCam();
    } catch (err) {
        if (!piError) throw err;
        piError.name = "PiCameraError"; // asıl neden bu; tarayıcının hatası yanıltıcı olur
        throw piError;
    }
    frameCanvas.width = video.videoWidth;
    frameCanvas.height = video.videoHeight;
}

async function enableBrowserCam() {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Bu tarayıcı kamera erişimini desteklemiyor.");
    }

    // Tarayıcı izin sorusu ya da kamera sistemi yanıt vermezse ekranda nedenini söyle
    const slowTimer = setTimeout(async () => {
        const perm = await navigator.permissions?.query({ name: "camera" }).catch(() => null);
        if (video.srcObject) return;
        setStatus(perm?.state === "prompt"
            ? "Kamera izni bekleniyor: açılan pencerede \"İzin ver\" seçin"
            : "Kamera sistemi yanıt vermiyor, bekleniyor...");
    }, SLOW_CAMERA_MS);

    try {
        await openWorkingCamera();
    } finally {
        clearTimeout(slowTimer);
    }
}

// --- EL ALGILAMA ---
let detectFailures = 0;
function detectHands(now) {
    const t0 = performance.now();
    try {
        if (!piFrame) frameCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
        hands.results = handLandmarker.detectForVideo(frameCanvas, now);
        detectFailures = 0;
    } catch (err) {
        // Tek karelik hata oyunu durdurmasın; sürerse sessiz kalma
        hands.results = null;
        diag.error = String(err?.message || err).slice(0, 200);
        if (++detectFailures === 1) console.error("El algılama hatası:", err);
        if (detectFailures === 60) onFail("El algılama çalışmıyor", diag.error);
    }
    diag.frames++;
    diag.ms += performance.now() - t0;
    if (hands.results?.landmarks?.length) diag.withHands++;
}

// Yeni kamera karesi geldiyse modeli çalıştırır. Yeni sonuç varsa true döner.
export function detect(now) {
    const frameId = piFrame || video.currentTime;
    if (frameId === lastFrameId) return false;
    lastFrameId = frameId;
    detectHands(now);
    return true;
}

export function fingertip(hand) {
    const joint = hand[7];
    const tip = hand[8];
    return { x: tip.x + (tip.x - joint.x) * TIP_EXTEND, y: tip.y + (tip.y - joint.y) * TIP_EXTEND };
}

// Modeli ve kamerayı açar. Olmazsa nedenini fail(başlık, ayrıntı) ile bildirip false döner.
export async function openHands(opts) {
    ({ video, frameCanvas, status: setStatus, fail: onFail } = opts);
    frameCtx = frameCanvas.getContext("2d", { alpha: false });
    try {
        await createHandLandmarker();
    } catch (err) {
        console.error(err);
        onFail(
            "Yapay zekâ modeli yüklenemedi",
            "İnternet yoksa bir kez internetliyken 'python3 cevrimdisi_hazirla.py' çalıştırın."
        );
        return false;
    }

    setStatus("Kamera açılıyor");
    initAudio();

    try {
        await enableCam();
    } catch (err) {
        console.error(err);
        const messages = {
            NotAllowedError: ["Kamera izni verilmedi", "Tarayıcıdan kamera iznini verip sayfayı yenileyin."],
            PiCameraError: ["Raspberry Pi kamerası açılamadı", err.message],
            NoFramesError: ["Kameradan görüntü gelmiyor", `Seçilen kamera: ${err.message}`],
        };
        const [title, detail] = messages[err?.name] ||
            ["Kamera açılamadı", `Kameranın takılı olduğundan emin olun. (${err?.name}: ${err?.message})`];
        onFail(title, detail);
        return false;
    }
    hands.width = frameCanvas.width;
    hands.height = frameCanvas.height;
    return true;
}

// --- AUDIO SYSTEM (Web Audio API) ---
let audioCtx = null;

export function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    // Tarayıcı kullanıcı etkileşimi olmadan başlatırsa "suspended" kalır
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
}

export function tone(freq, start, duration, { type = "sine", volume = 0.3 } = {}) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.linearRampToValueAtTime(0.01, start + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.05);
}

export function playSuccessSound() {
    initAudio();
    const now = audioCtx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, now + i * 0.1, 0.25)); // C5 E5 G5 C6
}

export function playFailSound() {
    initAudio();
    tone(200, audioCtx.currentTime, 0.4, { type: "square", volume: 0.2 });
}

export function playTickSound() {
    initAudio();
    tone(880, audioCtx.currentTime, 0.08, { volume: 0.15 });
}

// Kiosk modunda (start_web_game.sh ?kiosk=1 ile açar) fare imlecini gizle
if (PARAMS.has("kiosk")) document.body.classList.add("kiosk");

// Otomatik başlatmada ses askıda kalırsa ilk dokunuş/tıklamada aç
window.addEventListener("pointerdown", initAudio, { passive: true });
window.addEventListener("keydown", initAudio);
