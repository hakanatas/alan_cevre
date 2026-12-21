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

// --- CONFIGURATION ---
const REF_WIDTH = 1280;            // PIXELS_PER_UNIT bu genişliğe göre ayarlandı
const BASE_PIXELS_PER_UNIT = 60;   // farklı kamera çözünürlüklerinde oranlanır
const HOLD_DURATION = 1000;        // ms: şekil bu süre sabit kalınca kontrol edilir
const FAIL_FEEDBACK_MS = 2000;
const SUCCESS_COUNTDOWN = 5;
const SMOOTHING = 0.5;             // 0 = yumuşatma yok, 1'e yaklaştıkça daha yavaş/sakin
const HYSTERESIS = 0.15;           // birim sınırında titremeyi önleyen ölü bölge
const LOCAL_MODEL = "hand_landmarker.task"; // repodaki model: çevrimdışı çalışır, 7.8 MB indirme yok

const QUESTIONS_SOURCE = [
    { area: 15, perimeter: 16 }, { area: 12, perimeter: 14 },
    { area: 16, perimeter: 16 }, { area: 8, perimeter: 12 },
    { area: 20, perimeter: 18 }, { area: 9, perimeter: 12 },
    { area: 10, perimeter: 14 }, { area: 6, perimeter: 10 },
];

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
if (new URLSearchParams(location.search).has("kiosk")) document.body.classList.add("kiosk");

// Otomatik başlatmada ses askıda kalırsa ilk dokunuş/tıklamada aç
window.addEventListener("pointerdown", initAudio, { passive: true });
window.addEventListener("keydown", initAudio);

// --- DOM ---
const $ = (id) => document.getElementById(id);
const video = $("webcam");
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
const elCurrentArea = $("current-area");
const elCurrentPerim = $("current-perimeter");
const boxUserArea = $("user-area-box");
const boxUserPerim = $("user-perimeter-box");
const progressLine = document.querySelector(".progress-line");

// --- STATE ---
let handLandmarker = null;
let lastVideoTime = -1;
let results = null;
let qIndex = 0;
let questions = [];
let isSuccess = false;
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
function shuffleQuestions() {
    questions = [...QUESTIONS_SOURCE];
    for (let i = questions.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [questions[i], questions[j]] = [questions[j], questions[i]];
    }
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
    try {
        handLandmarker = await HandLandmarker.createFromOptions(vision, opts("GPU"));
    } catch (err) {
        // Raspberry Pi gibi cihazlarda GPU delegesi başarısız olabilir
        console.warn("GPU delegesi açılamadı, CPU'ya geçiliyor:", err);
        handLandmarker = await HandLandmarker.createFromOptions(vision, opts("CPU"));
    }
}

async function enableCam() {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Bu tarayıcı kamera erişimini desteklemiyor.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
    });
    video.srcObject = stream;
    await new Promise((resolve) => video.addEventListener("loadeddata", resolve, { once: true }));

    // Canvas boyutu bir kez ayarlanır (eskiden her karede ayarlanıyor, tampon her karede yeniden oluşuyordu)
    canvasElement.width = video.videoWidth;
    canvasElement.height = video.videoHeight;
    pixelsPerUnit = BASE_PIXELS_PER_UNIT * (video.videoWidth / REF_WIDTH);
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
        const denied = err?.name === "NotAllowedError";
        showError(
            denied ? "Kamera izni verilmedi" : "Kamera açılamadı",
            denied ? "Tarayıcıdan kamera iznini verip sayfayı yenileyin." : "Kameranın takılı olduğundan emin olun."
        );
        return;
    }

    shuffleQuestions();
    updateUI(questions[0]);

    loadingScreen.style.opacity = 0;
    setTimeout(() => loadingScreen.classList.add("hidden"), 500);

    requestAnimationFrame(predictWebcam);
}

// --- GAME LOOP ---
function predictWebcam(now) {
    // Yalnızca yeni kare geldiyse modeli çalıştır
    if (video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        results = handLandmarker.detectForVideo(video, now);
    }

    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);

    if (isSuccess) {
        if (frozenShape) drawShape(frozenShape, true, false);
    } else if (results?.landmarks) {
        processGameLogic(results.landmarks, now);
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

function processGameLogic(landmarks, now) {
    const w = canvasElement.width;
    const h = canvasElement.height;

    canvasCtx.fillStyle = COLOR_TIP;
    for (const hand of landmarks) {
        const tip = hand[8];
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

    const a = landmarks[0][8];
    const b = landmarks[1][8];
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
        for (const k in raw) smoothBox[k] = smoothBox[k] * SMOOTHING + raw[k] * (1 - SMOOTHING);
    }
    const { left, top, right, bottom } = smoothBox;

    const unitW = toUnits(right - left, prevUnitW);
    const unitH = toUnits(bottom - top, prevUnitH);
    const area = unitW * unitH;
    const perim = 2 * (unitW + unitH);

    const shape = {
        left, top, unitW, unitH,
        snappedRight: left + unitW * pixelsPerUnit,
        snappedBottom: top + unitH * pixelsPerUnit,
    };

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
    drawHoldProgress(left + (shape.snappedRight - left) / 2, top - 40, progress);

    if (progress < 1) return;

    verdictGiven = true;
    holdStartTime = null;
    const target = questions[qIndex];
    if (area === target.area && perim === target.perimeter) {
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
    placeLabel(label, (shape.left + shape.snappedRight) / 2, (shape.top + shape.snappedBottom) / 2);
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

function drawShape({ left, top, unitW, unitH, snappedRight, snappedBottom }, isFrozen, isFail) {
    const mainColor = isFail ? COLOR_FAIL : COLOR_OK;

    // Birim kareler
    canvasCtx.beginPath();
    canvasCtx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    canvasCtx.lineWidth = 2;
    for (let i = 0; i <= unitW; i++) {
        const gx = left + i * pixelsPerUnit;
        canvasCtx.moveTo(gx, top);
        canvasCtx.lineTo(gx, snappedBottom);
    }
    for (let i = 0; i <= unitH; i++) {
        const gy = top + i * pixelsPerUnit;
        canvasCtx.moveTo(left, gy);
        canvasCtx.lineTo(snappedRight, gy);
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
    canvasCtx.strokeRect(left, top, snappedRight - left, snappedBottom - top);
    canvasCtx.restore();
}

// Sadece değer değişince DOM'a yaz (her karede yazmak gereksiz stil/yerleşim hesabı tetikliyordu)
function updateStats(area, perim) {
    if (area === shownArea && perim === shownPerim) return;
    shownArea = area;
    shownPerim = perim;

    elCurrentArea.innerText = area;
    elCurrentPerim.innerText = perim;

    const target = questions[qIndex];
    boxUserArea.classList.toggle("active-match", area === target.area);
    boxUserPerim.classList.toggle("active-match", perim === target.perimeter);
}

function setProgress(done, color) {
    progressLine.style.width = `${(done / questions.length) * 100}%`;
    progressLine.style.backgroundColor = color;
}

function updateUI(q) {
    elLevel.innerText = `GÖREV ${qIndex + 1} / ${questions.length}`;
    elTargetArea.innerText = q.area;
    elTargetPerim.innerText = q.perimeter;
    setProgress(qIndex, COLOR_TIP);
}

function triggerSuccess(shape) {
    if (isSuccess) return;
    isSuccess = true;
    playSuccessSound();

    frozenShape = shape;
    successTitle.innerText = PRAISE_MESSAGES[Math.floor(Math.random() * PRAISE_MESSAGES.length)];

    clearOverlay();
    const label = document.createElement("div");
    label.className = "dimension-label";
    label.innerText = `${shape.unitW} x ${shape.unitH}`;
    placeLabel(label, (shape.left + shape.snappedRight) / 2, (shape.top + shape.snappedBottom) / 2);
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
            nextLevel();
        }
    }, 1000);
}

function nextLevel() {
    isSuccess = false;
    frozenShape = null;
    clearOverlay();
    resetTracking();
    successOverlay.classList.remove("visible");
    setTimeout(() => successOverlay.classList.add("hidden"), 300);

    qIndex++;
    if (qIndex >= questions.length) {
        shuffleQuestions();
        qIndex = 0;
    }

    updateUI(questions[qIndex]);
    shownArea = shownPerim = -1; // yeni hedefe göre renkleri yeniden hesapla
    updateStats(0, 0);
}

start();
