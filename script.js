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

const PARAMS = new URLSearchParams(location.search);

// --- CONFIGURATION ---
const REF_WIDTH = 1280;            // PIXELS_PER_UNIT bu genişliğe göre ayarlandı
const BASE_PIXELS_PER_UNIT = 60;   // farklı kamera çözünürlüklerinde oranlanır
const HOLD_DURATION = 2500;        // ms: şekil bu süre sabit kalınca kontrol edilir (düşünme payı)
const FAIL_FEEDBACK_MS = 2000;
const FRAME_TIMEOUT_MS = 6000;     // kamera açıldıktan sonra ilk kare için en uzun bekleme
const SLOW_CAMERA_MS = 5000;       // bu süreden sonra ekranda neyin beklendiği yazılır
const SUCCESS_COUNTDOWN = 5;
const SMOOTHING = 0.5;             // 0 = yumuşatma yok, 1'e yaklaştıkça daha yavaş/sakin
const TIP_EXTEND = 0.42;           // model ucu parmağın etli kısmının ortasına koyar; gerçek uç son boğumun ~%42 ilerisi (fotoğrafta ölçüldü)
const HYSTERESIS = 0.15;           // birim sınırında titremeyi önleyen ölü bölge
const LOCAL_MODEL = "hand_landmarker.task"; // repodaki model: çevrimdışı çalışır, 7.8 MB indirme yok

const TASKS_PER_LEVEL = 3;
const LEVEL_INTRO_MS = 3500;
const IDLE_RESET_MS = 90000;       // bu süre el görünmezse yeni oyuncu var sayılır, 1. seviyeye dönülür

// Ekrana ve kollara sığan dikdörtgenler: kenarlar 2–5 birim
const RECTS = [];
for (let w = 2; w <= 5; w++) for (let h = w; h <= 5; h++) RECTS.push({ w, h, area: w * h, perimeter: 2 * (w + h) });

const uniq = (arr) => [...new Set(arr)];

// Seviyeler: önce tek ölçü, sonra ikisi birden, en sonda canlı sayılar gizli.
// ask: hangi ölçülerin hedeflendiği; live: alttaki "SENİN YAPTIĞIN" sayıları görünsün mü
const LEVELS = [
    {
        name: "ALAN",
        hint: "İstenen ALANDA bir dikdörtgen yap. İçindeki kareleri say!",
        ask: { area: true, perimeter: false },
        live: true,
        pool: () => uniq(RECTS.filter((r) => r.h <= 4).map((r) => r.area)).map((area) => ({ area })),
    },
    {
        name: "ÇEVRE",
        hint: "İstenen ÇEVREDE bir dikdörtgen yap. Kenarları dolaş, birimleri say!",
        ask: { area: false, perimeter: true },
        live: true,
        pool: () => uniq(RECTS.filter((r) => r.h <= 4).map((r) => r.perimeter)).map((perimeter) => ({ perimeter })),
    },
    {
        name: "ALAN + ÇEVRE",
        hint: "Hem alanı hem çevreyi tutturan dikdörtgeni bul!",
        ask: { area: true, perimeter: true },
        live: true,
        pool: () => RECTS.filter((r) => r.area <= 10).map(({ area, perimeter }) => ({ area, perimeter })),
    },
    {
        name: "USTA",
        hint: "Sayılar artık gizli! Kareleri ve kenarları kendin say.",
        ask: { area: true, perimeter: true },
        live: false,
        pool: () => RECTS.filter((r) => r.area >= 12).map(({ area, perimeter }) => ({ area, perimeter })),
    },
];

// Öğretmen için: index.html?seviye=3 → 3. seviyeden başla
const START_LEVEL = Math.min(
    LEVELS.length - 1,
    Math.max(0, (parseInt(PARAMS.get("seviye"), 10) || 1) - 1)
);

const PRAISE_MESSAGES = ["HARİKA!", "MÜKEMMEL!", "DOĞRU YAPTIN!", "SÜPERSİN!", "TEBRİKLER!", "BRAVO!"];

const COLOR_OK = "#32ff32";
const COLOR_FAIL = "#ff3232";
const COLOR_TIP = "#00d2ff";

// --- AUDIO SYSTEM (Web Audio API) ---
let audioCtx = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    // Tarayıcı kullanıcı etkileşimi olmadan başlatırsa "suspended" kalır
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
}

function tone(freq, start, duration, { type = "sine", volume = 0.3 } = {}) {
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

function playSuccessSound() {
    initAudio();
    const now = audioCtx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, now + i * 0.1, 0.25)); // C5 E5 G5 C6
}

function playFailSound() {
    initAudio();
    tone(200, audioCtx.currentTime, 0.4, { type: "square", volume: 0.2 });
}

function playTickSound() {
    initAudio();
    tone(880, audioCtx.currentTime, 0.08, { volume: 0.15 });
}

// Kiosk modunda (start_web_game.sh ?kiosk=1 ile açar) fare imlecini gizle
if (PARAMS.has("kiosk")) document.body.classList.add("kiosk");

// Otomatik başlatmada ses askıda kalırsa ilk dokunuş/tıklamada aç
window.addEventListener("pointerdown", initAudio, { passive: true });
window.addEventListener("keydown", initAudio);

// --- DOM ---
const $ = (id) => document.getElementById(id);
const video = $("webcam");
// Ekranda görünen kamera karesi. Canlı video yerine, elin arandığı karenin kendisi gösterilir;
// böylece noktalar hesaplama sürerken hareket eden parmağın gerisinde kalmaz.
const frameCanvas = $("camera_frame");
const frameCtx = frameCanvas.getContext("2d", { alpha: false });
const canvasElement = $("output_canvas");
const canvasCtx = canvasElement.getContext("2d");
const viewport = $("viewport");
const loadingScreen = $("loading-screen");
const loadingText = $("loading-text");
const loadingSubtext = $("loading-subtext");
const loadingSpinner = $("loading-spinner");
const handUiOverlay = $("hand-ui-overlay");
const successOverlay = $("success-overlay");
const successTitle = successOverlay.querySelector("h1");
const timerValEl = $("timer-val");
const elTargetArea = $("target-area");
const elTargetPerim = $("target-perimeter");
const elLevel = $("level-indicator");
const elLevelName = $("level-name");
const elLevelPips = $("level-pips");
const elInstruction = $("instruction-text");
const targetAreaItem = $("target-area-item");
const targetPerimItem = $("target-perim-item");
const targetDivider = $("target-divider");
const levelOverlay = $("level-overlay");
const successSubtitle = successOverlay.querySelector("p");
const nextLabelEl = $("next-label");
const elCurrentArea = $("current-area");
const elCurrentPerim = $("current-perimeter");
const boxUserArea = $("user-area-box");
const boxUserPerim = $("user-perimeter-box");
const progressLine = document.querySelector(".progress-line");

// --- STATE ---
let handLandmarker = null;
let delegate = "GPU";
let lastFrameId = -1;
let piFrame = 0;            // Pi kamera modülü kullanılıyorsa son karenin numarası, yoksa 0
let results = null;
let levelIndex = 0;
let qIndex = 0;
let questions = [];
let isSuccess = false;
let inIntro = false;
let lastHandsSeen = 0;
let frozenShape = null;
let pixelsPerUnit = BASE_PIXELS_PER_UNIT;

let holdStartTime = null;
let verdictGiven = false;   // aynı şekil tutuldukça tekrar tekrar "YANLIŞ" verilmesin
let prevUnitW = 0;
let prevUnitH = 0;
let failUntil = 0;
let smoothBox = null;       // {left, right, top, bottom} — titreşimi azaltmak için EMA

let shownArea = -1;
let shownPerim = -1;

// --- HELPERS ---
function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

const level = () => LEVELS[levelIndex];

function isCorrect(q, area, perim) {
    return (q.area === undefined || q.area === area) && (q.perimeter === undefined || q.perimeter === perim);
}

function showError(title, detail) {
    loadingScreen.classList.remove("hidden");
    loadingScreen.style.opacity = 1;
    loadingSpinner?.classList.add("hidden");
    loadingText.innerText = title;
    loadingSubtext.innerText = detail;
}

// Canvas piksel koordinatını viewport içindeki ekran koordinatına çevirir.
// Canvas CSS ile ölçekleniyor ve aynalanıyor (scaleX(-1)); etiketler bu yüzden doğrudan
// canvas koordinatıyla yerleştirilince yanlış yerde çıkıyordu.
function toViewport(x, y) {
    const c = canvasElement.getBoundingClientRect();
    const v = viewport.getBoundingClientRect();
    return {
        x: c.left - v.left + (1 - x / canvasElement.width) * c.width,
        y: c.top - v.top + (y / canvasElement.height) * c.height,
    };
}

function placeLabel(el, x, y) {
    const p = toViewport(x, y);
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
}

function clearOverlay() {
    if (handUiOverlay.firstChild) handUiOverlay.replaceChildren();
}

// Yuvarlama + histerezis: sınırda (ör. 3.49 ↔ 3.51) her karede değişip tutmayı sıfırlamasın
function toUnits(rawPx, prev) {
    const v = rawPx / pixelsPerUnit;
    if (prev > 0 && Math.abs(v - prev) < 0.5 + HYSTERESIS) return prev;
    return Math.max(1, Math.round(v));
}

// --- INITIALIZATION ---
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

function startDiagnostics() {
    diagEl = document.createElement("pre");
    diagEl.id = "tani";
    viewport.appendChild(diagEl);
    const gpu = gpuName();
    diag.since = performance.now();
    setInterval(() => {
        const now = performance.now();
        const n = diag.frames;
        diagEl.textContent = [
            `İşlemci  : ${delegate}   (değiştir: C = CPU, G = GPU)`,
            `Kart     : ${gpu}`,
            `Görüntü  : ${canvasElement.width}x${canvasElement.height}`,
            `Hız      : ${(n / ((now - diag.since) / 1000)).toFixed(1)} kare/sn, ${n ? (diag.ms / n).toFixed(0) : "-"} ms`,
            `El       : ${results?.landmarks?.length ?? 0}   (son saniyede ${diag.withHands}/${n} karede)`,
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
    loadingSubtext.innerText = `Görüntü bekleniyor: ${label}`;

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
    loadingSubtext.innerText = "Raspberry Pi kamerası açılıyor";
    await fetchPiFrame();
    runPiCamera();
    return true;
}

function setupCanvas(width, height) {
    // Canvas boyutu bir kez ayarlanır (her karede ayarlamak tamponu yeniden oluşturur)
    canvasElement.width = width;
    canvasElement.height = height;
    pixelsPerUnit = BASE_PIXELS_PER_UNIT * (width / REF_WIDTH);
}

async function enableCam() {
    let piError = null;
    try {
        if (await openPiCamera()) return setupCanvas(frameCanvas.width, frameCanvas.height);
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
    setupCanvas(video.videoWidth, video.videoHeight);
}

async function enableBrowserCam() {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Bu tarayıcı kamera erişimini desteklemiyor.");
    }

    // Tarayıcı izin sorusu ya da kamera sistemi yanıt vermezse ekranda nedenini söyle
    const slowTimer = setTimeout(async () => {
        const perm = await navigator.permissions?.query({ name: "camera" }).catch(() => null);
        if (video.srcObject) return;
        loadingSubtext.innerText = perm?.state === "prompt"
            ? "Kamera izni bekleniyor: açılan pencerede \"İzin ver\" seçin"
            : "Kamera sistemi yanıt vermiyor, bekleniyor...";
    }, SLOW_CAMERA_MS);

    try {
        await openWorkingCamera();
    } finally {
        clearTimeout(slowTimer);
    }
}

async function start() {
    try {
        await createHandLandmarker();
    } catch (err) {
        console.error(err);
        showError(
            "Yapay zekâ modeli yüklenemedi",
            "İnternet yoksa bir kez internetliyken 'python3 cevrimdisi_hazirla.py' çalıştırın."
        );
        return;
    }

    loadingText.innerText = "Başlatılıyor...";
    loadingSubtext.innerText = "Kamera açılıyor";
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
        showError(title, detail);
        return;
    }

    buildLevelPips();
    loadingScreen.style.opacity = 0;
    setTimeout(() => loadingScreen.classList.add("hidden"), 500);
    startLevel(START_LEVEL);
    if (PARAMS.has("tani")) startDiagnostics();

    requestAnimationFrame(predictWebcam);
}

// --- GAME LOOP ---
let detectFailures = 0;
function detectHands(now) {
    const t0 = performance.now();
    try {
        if (!piFrame) frameCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
        results = handLandmarker.detectForVideo(frameCanvas, now);
        detectFailures = 0;
    } catch (err) {
        // Tek karelik hata oyunu durdurmasın; sürerse sessiz kalma
        results = null;
        diag.error = String(err?.message || err).slice(0, 200);
        if (++detectFailures === 1) console.error("El algılama hatası:", err);
        if (detectFailures === 60) showError("El algılama çalışmıyor", diag.error);
    }
    diag.frames++;
    diag.ms += performance.now() - t0;
    if (results?.landmarks?.length) diag.withHands++;
}

function predictWebcam(now) {
    // Yalnızca yeni kare geldiyse modeli çalıştır
    const frameId = piFrame || video.currentTime;
    if (frameId !== lastFrameId) {
        lastFrameId = frameId;
        detectHands(now);
    }

    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);

    if (results?.landmarks?.length) lastHandsSeen = now;

    if (isSuccess) {
        if (frozenShape) drawShape(frozenShape, true, false);
    } else if (inIntro) {
        clearOverlay();
    } else if (results?.landmarks) {
        processGameLogic(results.landmarks, now);
    }

    // Oyuncu gitti: bir sonraki çocuk baştan başlasın
    const progressed = levelIndex !== START_LEVEL || qIndex > 0;
    if (!isSuccess && !inIntro && progressed && now - lastHandsSeen > IDLE_RESET_MS) {
        startLevel(START_LEVEL);
    }

    requestAnimationFrame(predictWebcam);
}

function resetTracking() {
    holdStartTime = null;
    verdictGiven = false;
    prevUnitW = 0;
    prevUnitH = 0;
    smoothBox = null;
}

function fingertip(hand) {
    const joint = hand[7];
    const tip = hand[8];
    return { x: tip.x + (tip.x - joint.x) * TIP_EXTEND, y: tip.y + (tip.y - joint.y) * TIP_EXTEND };
}

function processGameLogic(landmarks, now) {
    const w = canvasElement.width;
    const h = canvasElement.height;

    canvasCtx.fillStyle = COLOR_TIP;
    for (const hand of landmarks) {
        const tip = fingertip(hand);
        canvasCtx.beginPath();
        canvasCtx.arc(tip.x * w, tip.y * h, 8, 0, 2 * Math.PI);
        canvasCtx.fill();
    }

    if (landmarks.length !== 2) {
        clearOverlay();
        updateStats(0, 0);
        resetTracking();
        return;
    }

    const a = fingertip(landmarks[0]);
    const b = fingertip(landmarks[1]);
    const raw = {
        left: Math.min(a.x, b.x) * w,
        right: Math.max(a.x, b.x) * w,
        top: Math.min(a.y, b.y) * h,
        bottom: Math.max(a.y, b.y) * h,
    };

    // Kenarlar üzerinde üstel yumuşatma (el sırası karede değişse de min/max sayesinde tutarlı)
    if (!smoothBox) {
        smoothBox = raw;
    } else {
        // Yalnızca küçük titremeyi yumuşat; el gerçekten hareket edince çerçeve parmağın gerisinde kalmasın
        const jitter = pixelsPerUnit / 4;
        for (const k in raw) {
            const weight = SMOOTHING * Math.max(0, 1 - Math.abs(raw[k] - smoothBox[k]) / jitter);
            smoothBox[k] = smoothBox[k] * weight + raw[k] * (1 - weight);
        }
    }
    const { left, top, right, bottom } = smoothBox;

    const unitW = toUnits(right - left, prevUnitW);
    const unitH = toUnits(bottom - top, prevUnitH);
    const area = unitW * unitH;
    const perim = 2 * (unitW + unitH);

    // Köşeler parmak uçlarında kalır; bölmeler aradaki alana eşit dağıtılır
    const shape = { left, top, right, bottom, unitW, unitH };

    const changed = unitW !== prevUnitW || unitH !== prevUnitH;
    prevUnitW = unitW;
    prevUnitH = unitH;

    if (changed) {
        holdStartTime = null;
        verdictGiven = false;
        failUntil = 0;
    }

    drawShape(shape, false, now < failUntil);
    updateStats(area, perim);

    if (verdictGiven) return; // karar verildi; kullanıcı şekli değiştirene kadar bekle

    if (holdStartTime === null) holdStartTime = now;
    const progress = Math.min((now - holdStartTime) / HOLD_DURATION, 1);
    drawHoldProgress(left + (right - left) / 2, top - 40, progress);

    if (progress < 1) return;

    verdictGiven = true;
    holdStartTime = null;
    if (isCorrect(questions[qIndex], area, perim)) {
        triggerSuccess(shape);
    } else {
        triggerFail(shape, now);
    }
}

let failLabelTimer = null;
function triggerFail(shape, now) {
    playFailSound();
    failUntil = now + FAIL_FEEDBACK_MS;

    // Animasyonu yeniden tetikle
    document.body.classList.remove("shake-effect");
    void document.body.offsetWidth;
    document.body.classList.add("shake-effect");

    viewport.querySelector(".fail-label")?.remove();
    const label = document.createElement("div");
    label.className = "fail-label";
    label.innerText = "YANLIŞ";
    placeLabel(label, (shape.left + shape.right) / 2, (shape.top + shape.bottom) / 2);
    viewport.appendChild(label);

    clearTimeout(failLabelTimer);
    failLabelTimer = setTimeout(() => {
        document.body.classList.remove("shake-effect");
        label.remove();
    }, FAIL_FEEDBACK_MS);
}

function drawHoldProgress(cx, cy, progress) {
    const radius = 20;
    canvasCtx.lineWidth = 4;

    canvasCtx.beginPath();
    canvasCtx.arc(cx, cy, radius, 0, 2 * Math.PI);
    canvasCtx.strokeStyle = "rgba(255, 255, 255, 0.3)";
    canvasCtx.stroke();

    const startAngle = -Math.PI / 2;
    canvasCtx.beginPath();
    canvasCtx.arc(cx, cy, radius, startAngle, startAngle + 2 * Math.PI * progress);
    canvasCtx.strokeStyle = "#ffffff";
    canvasCtx.stroke();

    canvasCtx.fillStyle = "#fff";
    canvasCtx.font = "bold 10px sans-serif";
    canvasCtx.textAlign = "center";
    canvasCtx.textBaseline = "middle";
    canvasCtx.fillText("TUT", cx, cy);
}

// Doğru cevapta gösterilen şekil: aynı merkezde, bölmeleri tam birim kare
function toUnitSquares({ left, top, right, bottom, unitW, unitH }) {
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    const halfW = (unitW * pixelsPerUnit) / 2;
    const halfH = (unitH * pixelsPerUnit) / 2;
    return { left: cx - halfW, top: cy - halfH, right: cx + halfW, bottom: cy + halfH, unitW, unitH };
}

function drawShape({ left, top, right, bottom, unitW, unitH }, isFrozen, isFail) {
    const mainColor = isFail ? COLOR_FAIL : COLOR_OK;

    // Birim bölmeler
    canvasCtx.beginPath();
    canvasCtx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    canvasCtx.lineWidth = 2;
    for (let i = 0; i <= unitW; i++) {
        const gx = left + (i * (right - left)) / unitW;
        canvasCtx.moveTo(gx, top);
        canvasCtx.lineTo(gx, bottom);
    }
    for (let i = 0; i <= unitH; i++) {
        const gy = top + (i * (bottom - top)) / unitH;
        canvasCtx.moveTo(left, gy);
        canvasCtx.lineTo(right, gy);
    }
    canvasCtx.stroke();

    // Dış çerçeve
    canvasCtx.save();
    canvasCtx.lineWidth = isFrozen ? 8 : 4;
    if (isFrozen) {
        canvasCtx.shadowColor = mainColor;
        canvasCtx.shadowBlur = 20;
    }
    canvasCtx.strokeStyle = mainColor;
    canvasCtx.strokeRect(left, top, right - left, bottom - top);
    canvasCtx.restore();
}

// Sadece değer değişince DOM'a yaz (her karede yazmak gereksiz stil/yerleşim hesabı tetikliyordu)
function updateStats(area, perim) {
    if (area === shownArea && perim === shownPerim) return;
    shownArea = area;
    shownPerim = perim;

    const { live } = level();
    const show = (n) => (live || n === 0 ? n : "?");
    elCurrentArea.innerText = show(area);
    elCurrentPerim.innerText = show(perim);

    // Usta seviyesinde yeşil vurgu da cevabı ele verir; orada kapalı
    const target = questions[qIndex];
    boxUserArea.classList.toggle("active-match", live && area === target.area);
    boxUserPerim.classList.toggle("active-match", live && perim === target.perimeter);
}

function setProgress(done, color) {
    progressLine.style.width = `${(done / questions.length) * 100}%`;
    progressLine.style.backgroundColor = color;
}

function buildLevelPips() {
    elLevelPips.replaceChildren(...LEVELS.map(() => document.createElement("span")));
}

function updateUI() {
    const lv = level();
    const q = questions[qIndex];
    elLevelName.innerText = `SEVİYE ${levelIndex + 1} · ${lv.name}`;
    elLevel.innerText = `GÖREV ${qIndex + 1} / ${questions.length}`;
    elInstruction.innerText = lv.hint;

    targetAreaItem.classList.toggle("hidden", !lv.ask.area);
    targetPerimItem.classList.toggle("hidden", !lv.ask.perimeter);
    targetDivider.classList.toggle("hidden", !(lv.ask.area && lv.ask.perimeter));
    if (lv.ask.area) elTargetArea.innerText = q.area;
    if (lv.ask.perimeter) elTargetPerim.innerText = q.perimeter;

    // Hedeflenmeyen ölçü altta soluk görünsün
    boxUserArea.classList.toggle("dim", !lv.ask.area);
    boxUserPerim.classList.toggle("dim", !lv.ask.perimeter);

    [...elLevelPips.children].forEach((pip, i) => {
        pip.className = i < levelIndex ? "done" : i === levelIndex ? "current" : "";
    });

    setProgress(qIndex, COLOR_TIP);
    shownArea = shownPerim = -1; // yeni hedefe göre sayıları ve renkleri yeniden hesapla
    updateStats(0, 0);
}

let introTimer = null;
function startLevel(i) {
    levelIndex = i;
    qIndex = 0;
    questions = shuffle(level().pool()).slice(0, TASKS_PER_LEVEL);
    resetTracking();
    updateUI();

    levelOverlay.querySelector(".level-kicker").innerText = `SEVİYE ${i + 1} / ${LEVELS.length}`;
    levelOverlay.querySelector("h1").innerText = level().name;
    levelOverlay.querySelector("p").innerText = level().hint;

    inIntro = true;
    levelOverlay.classList.remove("hidden");
    requestAnimationFrame(() => levelOverlay.classList.add("visible"));
    clearTimeout(introTimer);
    introTimer = setTimeout(() => {
        levelOverlay.classList.remove("visible");
        setTimeout(() => levelOverlay.classList.add("hidden"), 300);
        inIntro = false;
        lastHandsSeen = performance.now();
    }, LEVEL_INTRO_MS);
}

function triggerSuccess(shape) {
    if (isSuccess) return;
    isSuccess = true;
    playSuccessSound();

    frozenShape = toUnitSquares(shape);
    const lastTask = qIndex === questions.length - 1;
    const lastLevel = levelIndex === LEVELS.length - 1;
    if (lastTask && lastLevel) {
        successTitle.innerText = "ŞAMPİYON!";
        successSubtitle.innerText = "Bütün seviyeleri bitirdin!";
        nextLabelEl.innerText = "Yeni oyun";
    } else {
        successTitle.innerText = PRAISE_MESSAGES[Math.floor(Math.random() * PRAISE_MESSAGES.length)];
        successSubtitle.innerText = lastTask ? `Seviye ${levelIndex + 1} tamamlandı` : "Görev tamamlandı";
        nextLabelEl.innerText = lastTask ? "Sonraki seviye" : "Sonraki görev";
    }

    clearOverlay();
    const label = document.createElement("div");
    label.className = "dimension-label";
    label.innerText = `${shape.unitW} x ${shape.unitH}`;
    placeLabel(label, (shape.left + shape.right) / 2, (shape.top + shape.bottom) / 2);
    handUiOverlay.appendChild(label);

    successOverlay.classList.remove("hidden");
    requestAnimationFrame(() => successOverlay.classList.add("visible"));

    setProgress(qIndex + 1, COLOR_OK);

    let countdown = SUCCESS_COUNTDOWN;
    timerValEl.innerText = countdown;
    const successTimer = setInterval(() => {
        countdown--;
        timerValEl.innerText = countdown;
        playTickSound();
        if (countdown <= 0) {
            clearInterval(successTimer);
            nextTask();
        }
    }, 1000);
}

function nextTask() {
    isSuccess = false;
    frozenShape = null;
    clearOverlay();
    resetTracking();
    successOverlay.classList.remove("visible");
    setTimeout(() => successOverlay.classList.add("hidden"), 300);

    qIndex++;
    if (qIndex < questions.length) {
        updateUI();
    } else {
        // Seviye bitti: sonrakine geç; son seviyeden sonra yeni oyun
        startLevel(levelIndex + 1 < LEVELS.length ? levelIndex + 1 : START_LEVEL);
    }
}

start();
