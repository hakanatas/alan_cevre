import { disc, distinct, pick, rand, shuffle, text } from "./ortak.js";

const ORANGE = "#ea580c";

// Eklemdeki açı (3 boyutlu, derece): parmak düzse 180'e yakın
function bend(a, b, c) {
    const u = [a.x - b.x, a.y - b.y, a.z - b.z], v = [c.x - b.x, c.y - b.y, c.z - b.z];
    const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    return (Math.acos(dot / (Math.hypot(...u) * Math.hypot(...v) || 1)) * 180) / Math.PI;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Açık parmakların uç noktaları. p: 21 el noktası (ekran pikseli)
export function raisedFingers(p) {
    const up = [];
    // Başparmak: düz olmalı ve ucu avuçtan dışarı açılmalı
    const palm = dist(p[5], p[17]);
    if (bend(p[2], p[3], p[4]) > 145 && dist(p[4], p[17]) > dist(p[3], p[17]) && dist(p[4], p[5]) > palm * 0.5) up.push(p[4]);
    for (const k of [5, 9, 13, 17]) {
        const straight = bend(p[k], p[k + 1], p[k + 3]) > 135;
        if (straight && dist(p[k + 3], p[0]) > dist(p[k + 1], p[0])) up.push(p[k + 3]);
    }
    return up;
}

const PLACES = ["birler", "onlar", "yüzler", "binler", "on binler", "yüz binler", "milyonlar"];
const grouped = (digits) => digits.join("").replace(/\B(?=(\d{3})+$)/g, " ");

function placeQuestion() {
    const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 7);
    const p = rand(1, 6), answer = digits[6 - p];
    return {
        id: `b${p}`, ust: `${PLACES[p][0].toLocaleUpperCase("tr") + PLACES[p].slice(1)} basamağındaki rakam kaç?`,
        soru: grouped(digits), cevap: answer,
        ipucu: "Sağdan say: birler, onlar, yüzler, binler, on binler, yüz binler, milyonlar.",
        yanlis: (n) => (digits.includes(n) ? `${n}, ${PLACES[6 - digits.indexOf(n)]} basamağında.` : `Bu sayıda ${n} rakamı yok.`),
        sonuc: () => `${PLACES[p][0].toLocaleUpperCase("tr") + PLACES[p].slice(1)} basamağında ${answer} var`,
    };
}

function missingQuestion() {
    const x = rand(2, 9), b = rand(3, 9);
    const [soru, tam, dene] = pick([
        [`□ × ${b} = ${x * b}`, `${x} × ${b} = ${x * b}`, (n) => `${n} × ${b} = ${n * b}`],
        [`${x * b} ÷ □ = ${b}`, `${x * b} ÷ ${x} = ${b}`, (n) => `${n} × ${b} = ${n * b}, ${x * b} olmalı`],
        [`${x * b} ÷ ${b} = □`, `${x * b} ÷ ${b} = ${x}`, (n) => `${n} × ${b} = ${n * b}, ${x * b} olmalı`],
    ]);
    return { id: soru, ust: "Kutuya hangi sayı gelmeli?", soru, cevap: x, ipucu: `${b}${suffix(b)} katlarını say: ${b}, ${b * 2}, ${b * 3}…`, yanlis: (n) => `${dene(n)}.`, sonuc: () => tam };
}
const suffix = (n) => ({ 3: "'ün", 4: "'ün", 5: "'in", 6: "'nın", 7: "'nin", 8: "'in", 9: "'un" })[n];

function orderQuestion() {
    for (;;) {
        const a = rand(2, 9), b = rand(2, 5), c = rand(2, 5);
        const [soru, cevap, once] = pick([
            [`${a} + ${b} × ${c}`, a + b * c, `Önce çarpma: ${b} × ${c} = ${b * c}`],
            [`${a * 2} − ${b} × ${c}`, a * 2 - b * c, `Önce çarpma: ${b} × ${c} = ${b * c}`],
            [`${a} + ${b * c} ÷ ${b}`, a + c, `Önce bölme: ${b * c} ÷ ${b} = ${c}`],
            [`(${a} + ${b}) ÷ ${c}`, (a + b) / c, `Önce parantez: ${a} + ${b} = ${a + b}`],
            [`(${a} − ${b}) × ${c}`, (a - b) * c, `Önce parantez: ${a} − ${b} = ${a - b}`],
        ]);
        if (!Number.isInteger(cevap) || cevap < 1 || cevap > 10) continue;
        return { id: soru, ust: "Sonuç kaç?", soru, cevap, ipucu: `${once}.`, yanlis: (n) => `${n} değil. İşlem sırasına dikkat et!`, sonuc: () => `${soru} = ${cevap}` };
    }
}

function mixedQuestion() {
    if (Math.random() < 0.5) {
        const x = rand(3, 10);
        return { id: `k${x}`, ust: "Hangi sayının karesi?", soru: `□² = ${x * x}`, cevap: x, ipucu: "Bir sayının karesi, kendisiyle çarpımıdır.", yanlis: (n) => `${n}² = ${n} × ${n} = ${n * n}.`, sonuc: () => `${x}² = ${x} × ${x} = ${x * x}` };
    }
    const b = rand(4, 9), k = rand(1, b - 1), q = rand(3, 9), n = b * q + k;
    return { id: `r${n}/${b}`, ust: "Kalan kaç?", soru: `${n} ÷ ${b}`, cevap: k, ipucu: `${b} × ${q} = ${b * q}. Geriye ne kaldı?`, yanlis: (m) => (m >= b ? `Kalan, ${b} sayısından küçük olmalı.` : `Kalan ${m} değil.`), sonuc: () => `${n} = ${b} × ${q} + ${k}` };
}

let recent = []; // son karelerdeki sayılar: tek karelik hata sayıyı değiştirmesin
let shown = 0;
let seen = 0;

export default {
    id: "parmak",
    ad: "Parmak Hesabı",
    konu: "Basamaklar ve işlemler",
    renk: { ana: "#c2410c", vurgu: "#ffe45c", yazi: "#ffffff" },
    tut: 2500,
    uclariCizer: true,
    ikon: `<svg viewBox="0 0 160 110"><g stroke="#1b2559" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" fill="#ffe45c"><path d="M58 104V66L36 50Q30 40 41 38L60 48V18Q61 8 68 8T76 18V46L82 12Q85 3 92 5T98 16L94 48 104 24Q109 16 115 20T118 31L107 58Q108 84 98 104Z"/></g><text x="136" y="40" text-anchor="middle" font-family="Grandstander" font-weight="800" font-size="44" fill="#1b2559">4</text></svg>`,
    seviyeler: [
        { ad: "Basamaklar", anlat: "Sayıyı oku, cevabı parmaklarını kaldırarak göster. İki elini de kullanabilirsin!", sorular: () => distinct(3, placeQuestion) },
        { ad: "Eksik sayı", anlat: "Kutuya gelecek sayıyı parmaklarınla göster!", sorular: () => distinct(3, missingQuestion) },
        { ad: "İşlem sırası", anlat: "Önce parantez, sonra çarpma ve bölme, en son toplama ve çıkarma!", sorular: () => distinct(3, orderQuestion) },
        { ad: "Kare ve kalan", anlat: "Son seviye: karesini hatırla, kalanı bul!", sorular: () => distinct(3, mixedQuestion) },
    ],
    basla() { recent = []; shown = 0; },

    kare(ctx, { hands, q, bitti, yeni, box }) {
        const tips = hands.flatMap((h) => raisedFingers(h.pts)).sort((a, b) => a.x - b.x);
        if (!bitti && yeni) {
            recent = [...recent, tips.length].slice(-5);
            seen = recent.filter((n) => n === tips.length).length;
            if (seen >= Math.min(3, recent.length)) shown = tips.length;
        }
        tips.forEach((t, i) => {
            disc(ctx, t.x, t.y - 12, 24, ORANGE);
            text(ctx, String(i + 1), t.x, t.y - 9, 30, "#ffffff", 0);
        });
        if (bitti || !shown || !hands.length) return null;
        return {
            anahtar: shown, dogru: shown === q.cevap, deger: shown, goster: String(shown),
            yer: { x: box.x + box.w / 2, y: box.y + box.h * 0.16 }, yanlis: q.yanlis(shown),
        };
    },
};
