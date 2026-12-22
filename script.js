import {
    PARAMS, pageUrl, hands, openHands, detect, fingertip, startDiagnostics,
    playSuccessSound, playFailSound, playTickSound,
} from "./kamera.js";

// --- CONFIGURATION ---
const REF_WIDTH = 1280;            // PIXELS_PER_UNIT bu genişliğe göre ayarlandı
const BASE_PIXELS_PER_UNIT = 60;   // farklı kamera çözünürlüklerinde oranlanır
const HOLD_DURATION = 2500;        // ms: şekil bu süre sabit kalınca kontrol edilir (düşünme payı)
const FAIL_FEEDBACK_MS = 2000;
const SUCCESS_COUNTDOWN = 5;
const SMOOTHING = 0.5;             // 0 = yumuşatma yok, 1'e yaklaştıkça daha yavaş/sakin
const HYSTERESIS = 0.15;           // birim sınırında titremeyi önleyen ölü bölge

const FROM_MENU = PARAMS.has("menu"); // oyun menüsünden açıldı: menüye dönülebilir
const MENU_HOLD_MS = 1500;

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

// --- DOM ---
const $ = (id) => document.getElementById(id);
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
function setupCanvas(width, height) {
    // Canvas boyutu bir kez ayarlanır (her karede ayarlamak tamponu yeniden oluşturur)
    canvasElement.width = width;
    canvasElement.height = height;
    pixelsPerUnit = BASE_PIXELS_PER_UNIT * (width / REF_WIDTH);
}

async function start() {
    const ok = await openHands({
        video: $("webcam"),
        frameCanvas: $("camera_frame"),
        status: (text) => {
            loadingText.innerText = "Başlatılıyor...";
            loadingSubtext.innerText = text;
        },
        fail: showError,
    });
    if (!ok) return;
    setupCanvas(hands.width, hands.height);
    if (FROM_MENU) $("menu-zone").classList.remove("hidden");

    buildLevelPips();
    loadingScreen.style.opacity = 0;
    setTimeout(() => loadingScreen.classList.add("hidden"), 500);
    startLevel(START_LEVEL);
    if (PARAMS.has("tani")) startDiagnostics(viewport);

    requestAnimationFrame(predictWebcam);
}

// --- GAME LOOP ---
function predictWebcam(now) {
    detect(now);
    const landmarks = hands.results?.landmarks;

    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);

    if (landmarks?.length) lastHandsSeen = now;
    if (FROM_MENU) checkMenuZone(landmarks ?? [], now);

    if (isSuccess) {
        if (frozenShape) drawShape(frozenShape, true, false);
    } else if (inIntro) {
        clearOverlay();
    } else if (landmarks) {
        processGameLogic(landmarks, now);
    }

    // Oyuncu gitti: menüden açıldıysa menüye dön
    if (FROM_MENU && !inIntro && now - lastHandsSeen > IDLE_RESET_MS) return goToMenu();

    // Oyuncu gitti: bir sonraki çocuk baştan başlasın
    const progressed = levelIndex !== START_LEVEL || qIndex > 0;
    if (!isSuccess && !inIntro && progressed && now - lastHandsSeen > IDLE_RESET_MS) {
        startLevel(START_LEVEL);
    }

    requestAnimationFrame(predictWebcam);
}

// --- Menüye dönüş: parmağı sol üstteki "MENÜ" yazısında tutmak ---
function goToMenu() {
    location.href = pageUrl("index.html");
}

let menuSince = null;
function checkMenuZone(landmarks, now) {
    const zone = $("menu-zone");
    const inside = landmarks.some((hand) => {
        const tip = fingertip(hand);
        const p = toViewport(tip.x * canvasElement.width, tip.y * canvasElement.height);
        return p.x > zone.offsetLeft && p.x < zone.offsetLeft + zone.offsetWidth &&
            p.y > zone.offsetTop && p.y < zone.offsetTop + zone.offsetHeight;
    });
    if (!inside) menuSince = null;
    else menuSince ??= now;
    const progress = inside ? (now - menuSince) / MENU_HOLD_MS : 0;
    zone.style.setProperty("--dolu", `${Math.min(progress, 1) * 100}%`);
    if (progress >= 1) goToMenu();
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

$("menu-zone").addEventListener("click", goToMenu);
start();
