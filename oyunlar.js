// Oyun menüsü ve yeni oyunların ortak kabuğu: seviyeler, tutma halkası, geri bildirim, yıldızlar.
// Her oyun oyunlar/ klasöründe; sorularını üretir ve her karede çocuğun cevabını okur.
import {
    PARAMS, pageUrl, hands, openHands, detect, fingertip, startDiagnostics,
    initAudio, playSuccessSound, playFailSound, playTickSound,
} from "./kamera.js";
import { INK, disc } from "./oyunlar/ortak.js";
import aci from "./oyunlar/aci.js";
import kesir from "./oyunlar/kesir.js";
import balon from "./oyunlar/balon.js";
import parmak from "./oyunlar/parmak.js";

// --- AYARLAR ---
const INTRO_MS = 4500;        // seviye tanıtımı
const SUCCESS_MS = 4500;      // doğru cevap ekranı
const END_MS = 12000;         // oyun sonu ekranı
const PICK_MS = 1500;         // menüde kart, oyunda "Menü" üstünde parmak tutma süresi
const NOTE_MS = 6000;         // yanlış cevap notu ekranda bu kadar kalır
const IDLE_MS = 90000;        // el görünmezse menüye dönülür
const GRACE_MS = 400;         // el bir an kaybolursa tutma süresi sıfırlanmaz
const HINT_AFTER = 2;         // bu kadar yanlıştan sonra ipucu gösterilir

const GAMES = [aci, kesir, balon, parmak];
// Alan ve Çevre kendi sayfasında çalışır
const AREA = {
    id: "alan", ad: "Alan ve Çevre", konu: "Dikdörtgen", adres: "alan.html",
    renk: { ana: "#101511", vurgu: "#32ff32", yazi: "#ffffff" },
    ikon: `<svg viewBox="0 0 160 110"><g fill="none" stroke="#32ff32"><path d="M20 16H140V94H20Z" stroke-width="7"/><path d="M50 16V94M80 16V94M110 16V94M20 55H140" stroke-width="3"/></g><circle cx="20" cy="16" r="11" fill="#00d2ff"/><circle cx="140" cy="94" r="11" fill="#00d2ff"/></svg>`,
};
const CARDS = [AREA, ...GAMES];

// Eski bağlantılar çalışsın: "/?seviye=3" doğrudan alan oyununu açardı
if (PARAMS.has("seviye") && !PARAMS.has("oyun")) {
    location.replace(pageUrl("alan.html", { seviye: PARAMS.get("seviye") }));
}

const $ = (id) => document.getElementById(id);
const canvas = $("cizim");
const ctx = canvas.getContext("2d");
const paper = $("kagit").firstElementChild;
const strip = $("serit");
const note = $("not");
const backButton = $("menuye-don");

// --- DURUM ---
let mode = "menu";            // menu | tanitim | oyun | dogru | son
let modeSince = 0;
let game = null;
let levelIndex = 0;
let questions = [];
let qIndex = 0;
let wrongs = 0;               // bu soruda yanlış sayısı
let stars = 0;                // ilk denemede doğru
let total = 0;
let solved = null;            // doğru cevap
let held = { key: null, since: 0, seen: 0, judged: false };
let noteUntil = 0;
let lastSeen = 0;
let screenHands = [];         // [{ pts: 21 nokta (ekran pikseli), tip }]
let tips = [];                // yumuşatılmış parmak uçları, soldan sağa
let hover = { el: null, since: 0 };
let countdown = 0;
// Çizim birimi: 1280x800 ekrana göre. Büyük ekranda yazılar ve çizgiler de aynı oranda büyür.
let unit = 1;

const setHtml = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };
const boxes = (html) => html.replaceAll("□", '<i class="kutu"></i>');

function setMode(next) {
    mode = next;
    modeSince = performance.now();
    document.body.dataset.ekran = next;
    held = { key: null, since: 0, seen: 0, judged: false };
}

// --- EL NOKTALARI → EKRAN (çizim birimiyle) ---
// Kamera karesi ekranı kaplar (object-fit: cover) ve aynalanır; noktalar da aynı yoldan geçer.
function readHands() {
    const W = innerWidth / unit, H = innerHeight / unit;
    const scale = Math.max(W / hands.width, H / hands.height);
    const kw = hands.width * scale, kh = hands.height * scale;
    const toScreen = (p) => ({ x: W / 2 + (0.5 - p.x) * kw, y: H / 2 + (p.y - 0.5) * kh, z: (p.z ?? 0) * kw });

    screenHands = [];
    for (const hand of hands.results?.landmarks ?? []) {
        const pts = hand.map(toScreen);
        const size = Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y);
        // Model bazen aynı eli iki kez bulur
        const twin = screenHands.some((h) => Math.hypot(h.pts[9].x - pts[9].x, h.pts[9].y - pts[9].y) < size * 0.4);
        if (!twin) screenHands.push({ pts, tip: toScreen(fingertip(hand)) });
    }

    // Küçük titremeyi yumuşat, gerçek harekette parmağın gerisinde kalma
    const raw = screenHands.map((h) => h.tip).sort((a, b) => a.x - b.x);
    tips = raw.map((t) => {
        const old = tips.find((o) => Math.hypot(o.x - t.x, o.y - t.y) < 18);
        if (!old) return t;
        const w = 0.6 * (1 - Math.hypot(old.x - t.x, old.y - t.y) / 18);
        return { x: old.x * w + t.x * (1 - w), y: old.y * w + t.y * (1 - w) };
    });
}

// --- PARMAKLA SEÇME ---
function checkHover(elements, now, onPick) {
    const inside = elements.find((el) => {
        const r = el.getBoundingClientRect();
        return tips.some((t) => t.x * unit > r.left && t.x * unit < r.right && t.y * unit > r.top && t.y * unit < r.bottom);
    }) ?? null;
    if (inside !== hover.el) {
        hover.el?.style.removeProperty("--dolu");
        hover = { el: inside, since: now };
        if (inside) playTickSound();
    }
    if (!inside) return;
    const progress = (now - hover.since) / PICK_MS;
    inside.style.setProperty("--dolu", Math.min(progress, 1));
    if (progress < 1) return;
    inside.style.removeProperty("--dolu");
    hover = { el: null, since: 0 };
    onPick(inside);
}

// --- MENÜ ---
function buildMenu() {
    CARDS.forEach((g, i) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "kart";
        card.dataset.oyun = g.id;
        card.style.cssText = `--ana:${g.renk.ana};--vurgu:${g.renk.vurgu};--sira:${i + 1}`;
        card.innerHTML = `<span class="ikon">${g.ikon}</span><b>${g.ad}</b><span class="konu">${g.konu}</span>`;
        card.addEventListener("click", () => openGame(g.id));
        $("menu").append(card);
    });
}

function openMenu() {
    game = null;
    note.classList.remove("acik");
    setMode("menu");
}

function openGame(id, level = 0) {
    const g = CARDS.find((c) => c.id === id);
    if (!g) return openMenu();
    if (g.adres) {
        location.href = pageUrl(g.adres, { menu: 1 });
        return;
    }
    game = g;
    stars = total = 0;
    for (const [k, v] of Object.entries(g.renk)) document.body.style.setProperty(`--${k}`, v);
    $("oyun-adi").innerText = g.ad;
    startLevel(Math.min(Math.max(level, 0), g.seviyeler.length - 1));
}

// --- SEVİYE AKIŞI ---
function startLevel(i) {
    levelIndex = i;
    qIndex = 0;
    const level = game.seviyeler[i];
    questions = level.sorular();
    showQuestion();
    paper.innerHTML = `<span class="ust">Seviye ${i + 1} / ${game.seviyeler.length}</span><h2>${level.ad}</h2><p>${level.anlat}</p>`;
    setMode("tanitim");
}

function showQuestion() {
    const q = questions[qIndex];
    wrongs = 0;
    solved = null;
    game.basla();
    note.classList.remove("acik");
    $("seviye-adi").innerText = `${levelIndex + 1}. ${game.seviyeler[levelIndex].ad}`;
    setHtml($("soru-ust"), q.ust);
    setHtml($("soru"), boxes(q.soru));
    setHtml($("cevap"), "–");
    $("adimlar").innerHTML = questions.map((_, i) => `<i class="${i < qIndex ? "bitti" : i === qIndex ? "simdi" : ""}"></i>`).join("");
}

function onCorrect(answer) {
    solved = answer;
    total++;
    if (!wrongs) stars++;
    playSuccessSound();
    note.classList.remove("acik");
    setHtml($("cevap"), boxes(answer.goster === "?" ? "✓" : answer.goster));
    paper.innerHTML = `<div class="damga">${wrongs ? "Aferin" : "Yıldızlı<br>pekiyi"}</div><p class="sonuc">${questions[qIndex].sonuc(answer.deger)}</p>`;
    $("adimlar").children[qIndex].className = "bitti";
    setMode("dogru");
}

function onWrong(answer, now) {
    wrongs++;
    playFailSound();
    const hint = wrongs >= HINT_AFTER ? `<span class="ipucu">İpucu: ${questions[qIndex].ipucu}</span>` : "";
    note.innerHTML = `<b>${answer.yanlis}</b>${hint}`;
    note.classList.remove("acik");
    void note.offsetWidth; // giriş hareketi her yanlışta yeniden oynasın
    note.classList.add("acik");
    noteUntil = now + NOTE_MS + (hint ? 3000 : 0);
}

function afterCorrect() {
    if (++qIndex < questions.length) {
        showQuestion();
        return setMode("oyun");
    }
    if (levelIndex + 1 < game.seviyeler.length) return startLevel(levelIndex + 1);
    paper.innerHTML = `<span class="ust">${game.ad}</span><h2>Oyun bitti!</h2>
        <div class="yildizlar">${Array.from({ length: total }, (_, i) => `<i class="${i < stars ? "dolu" : ""}" style="--sira:${i}">★</i>`).join("")}</div>
        <p>İlk denemede doğru: <b>${stars} / ${total}</b></p>`;
    playSuccessSound();
    setMode("son");
}

// --- OYUN KARESİ ---
function drawRing(at, progress) {
    disc(ctx, at.x, at.y, 34, "#ffffff", 4);
    ctx.lineCap = "butt";
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 29, -Math.PI / 2, -Math.PI / 2 + progress * 2 * Math.PI);
    ctx.strokeStyle = game.renk.ana;
    ctx.stroke();
    ctx.font = "800 17px Grandstander, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = INK;
    ctx.fillText("TUT", at.x, at.y + 2);
}

function drawTips() {
    for (const t of tips) disc(ctx, t.x, t.y, 9, "#00b8f0", 4);
}

function gameFrame(now, fresh) {
    const top = strip.offsetHeight / unit;
    const box = { x: 0, y: top, w: innerWidth / unit, h: innerHeight / unit - top };
    const q = questions[qIndex];
    const answer = game.kare(ctx, { tips, hands: screenHands, box, q, now, yeni: fresh, bitti: solved });
    if (mode !== "oyun") return;
    if (!game.uclariCizer) drawTips();

    if (now > noteUntil) note.classList.remove("acik");
    if (!answer || answer.bekle) {
        if (now - held.seen < GRACE_MS) return;
        held = { key: null, since: 0, seen: 0, judged: false };
        setHtml($("cevap"), answer?.goster ?? "–");
        return;
    }
    if (answer.anahtar !== held.key) held = { key: answer.anahtar, since: now, seen: now, judged: false };
    held.seen = now;
    setHtml($("cevap"), answer.goster);
    if (held.judged) return; // karar verildi; çocuk cevabı değiştirene kadar bekle

    const progress = Math.min((now - held.since) / game.tut, 1);
    drawRing(answer.yer, progress);
    if (progress < 1) return;
    held.judged = true;
    if (answer.dogru) onCorrect(answer);
    else onWrong(answer, now);
}

// --- ANA DÖNGÜ ---
function resize() {
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(innerWidth * scale);
    canvas.height = Math.round(innerHeight * scale);
    unit = Math.max(0.6, Math.min(innerWidth / 1280, innerHeight / 800));
    ctx.setTransform(scale * unit, 0, 0, scale * unit, 0, 0);
}

function loop(now) {
    const fresh = detect(now);
    if (fresh) readHands();
    if (screenHands.length) lastSeen = now;
    ctx.clearRect(0, 0, innerWidth / unit, innerHeight / unit);

    if (mode === "menu") {
        drawTips();
        checkHover([...document.querySelectorAll(".kart")], now, (card) => openGame(card.dataset.oyun));
    } else {
        if (mode !== "son") gameFrame(now, fresh);
        checkHover([backButton], now, openMenu);
        const age = now - modeSince;
        const left = Math.ceil((SUCCESS_MS - age) / 1000);
        if (mode === "dogru" && left !== countdown && left <= 3 && left > 0) playTickSound();
        countdown = left;
        if (mode === "tanitim" && age > INTRO_MS) setMode("oyun");
        else if (mode === "dogru" && age > SUCCESS_MS) afterCorrect();
        else if ((mode === "son" && age > END_MS) || now - lastSeen > IDLE_MS) openMenu();
    }
    requestAnimationFrame(loop);
}

async function start() {
    const say = (title, detail) => {
        $("yukleme-baslik").innerText = title;
        $("yukleme-alt").innerText = detail;
    };
    const ok = await openHands({
        video: $("webcam"),
        frameCanvas: $("kare"),
        status: (detail) => say("Kamera açılıyor…", detail),
        fail: (title, detail) => {
            say(title, detail);
            $("yukleme").classList.add("hata");
            document.body.dataset.ekran = "yukleniyor";
        },
    });
    if (!ok) return;
    // Canvas yazıları da doğru yazı tipiyle çizilsin
    await document.fonts.load("800 40px Grandstander", "0ğış").catch(() => {});
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", (e) => { if (e.key === "Escape") openMenu(); });
    backButton.addEventListener("click", openMenu);
    if (PARAMS.has("tani")) startDiagnostics(document.body);
    lastSeen = performance.now();

    // Öğretmen için: index.html?oyun=kesir&seviye=2 → menüsüz, o seviyeden başla
    if (PARAMS.has("oyun")) openGame(PARAMS.get("oyun"), (parseInt(PARAMS.get("seviye"), 10) || 1) - 1);
    else openMenu();
    requestAnimationFrame(loop);
}

buildMenu();
initAudio();
start();
