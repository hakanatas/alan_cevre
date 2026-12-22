import { INK, PAPER, disc, distinct, pick, rand, shuffle, text } from "./ortak.js";

const COLORS = ["#e11d48", "#f59e0b", "#0ea5e9", "#16a34a", "#db2777", "#ea580c"];

const OPS = {
    topla: { hesap: (a, b) => a + b, yaz: (a, b) => `${a} + ${b}`, ad: "Toplamı" },
    cikar: { hesap: (a, b) => Math.abs(a - b), yaz: (a, b) => `${Math.max(a, b)} − ${Math.min(a, b)}`, ad: "Farkı" },
    carp: { hesap: (a, b) => a * b, yaz: (a, b) => `${a} × ${b}`, ad: "Çarpımı" },
    bol: { hesap: (a, b) => Math.max(a, b) / Math.min(a, b), yaz: (a, b) => `${Math.max(a, b)} ÷ ${Math.min(a, b)}`, ad: "Bölümü" },
};

// Altı balonda yalnızca bir doğru çift olsun; çiftin biri solda biri sağda dursun ki kollar çaprazlanmasın
function makeQuestion(op, pair, decoy, ipucu) {
    const { hesap, yaz, ad } = OPS[op];
    for (;;) {
        const [a, b] = pair();
        const target = hesap(a, b), set = new Set([a, b]);
        for (let i = 0; i < 200 && set.size < 6; i++) set.add(decoy(a, b));
        const nums = [...set];
        let hits = 0;
        nums.forEach((x, i) => nums.slice(i + 1).forEach((z) => { if (hesap(x, z) === target) hits++; }));
        if (nums.length < 6 || hits !== 1) continue;
        const rest = shuffle(nums.slice(2));
        const [left, right] = shuffle([a, b]);
        return {
            id: `${op}${target}`, op, hedef: target,
            sayilar: [...shuffle([left, rest[0], rest[1]]), ...shuffle([right, rest[2], rest[3]])],
            ust: `${ad} şu sayı olan iki balonu tut`, soru: String(target), ipucu: ipucu(target),
            sonuc: () => `${yaz(a, b)} = ${target}`,
        };
    }
}

const level = (ad, anlat, op, pair, decoy, ipucu) => ({
    ad, anlat, sorular: () => distinct(3, () => makeQuestion(op, pair, decoy, ipucu)),
});

let popped = null; // patlayan iki balon: { i, j, t }

export default {
    id: "balon",
    ad: "Balon Çifti",
    konu: "Zihinden dört işlem",
    renk: { ana: "#be123c", vurgu: "#bfe8ff", yazi: "#ffffff" },
    tut: 1800,
    uclariCizer: true,
    ikon: `<svg viewBox="0 0 160 110"><path d="M50 74Q56 90 46 106M112 66Q104 86 114 106" fill="none" stroke="#1b2559" stroke-width="5" stroke-linecap="round"/><ellipse cx="50" cy="40" rx="30" ry="34" fill="#bfe8ff" stroke="#1b2559" stroke-width="7"/><ellipse cx="112" cy="34" rx="28" ry="31" fill="#fff" stroke="#1b2559" stroke-width="7"/><text x="50" y="52" text-anchor="middle" font-family="Grandstander" font-weight="800" font-size="34" fill="#1b2559">6</text><text x="112" y="46" text-anchor="middle" font-family="Grandstander" font-weight="800" font-size="34" fill="#1b2559">7</text></svg>`,
    seviyeler: [
        level("Toplam", "İki balona iki parmağınla aynı anda dokun. Toplamları hedefi versin!", "topla",
            () => { const t = rand(5, 10) * 10, a = rand(11, t - 11); return [a, t - a]; },
            (a, b) => (Math.random() < 0.5 ? pick([a, b]) + pick([-10, 10, -1, 1, 2, -2]) : rand(11, 89)),
            (t) => `Birler basamakları toplanınca ${t % 10} ile bitmeli: 3 ve 7, 4 ve 6 gibi.`),
        level("Fark", "Bu kez aralarındaki fark hedefi versin. Büyükten küçüğü çıkar!", "cikar",
            () => { const d = rand(6, 35), a = rand(15, 60); return [a, a + d]; },
            () => rand(11, 95),
            (t) => `Küçük sayıya ${t} ekleyince büyük sayıyı bulmalısın.`),
        level("Çarpım", "Çarpımları hedefi veren iki balonu bul!", "carp",
            () => [rand(3, 9), rand(4, 12)].sort(() => Math.random() - 0.5),
            () => rand(2, 12),
            (t) => `${t} hangi sayıların çarpım tablosunda var?`),
        level("Bölüm", "Büyük sayıyı küçüğe böl, hedefi bul!", "bol",
            () => { const b = rand(3, 9), q = rand(3, 9); return [b, b * q]; },
            () => (Math.random() < 0.5 ? rand(2, 12) : rand(3, 9) * rand(3, 9)),
            (t) => `Küçük sayının ${t} katı, büyük sayı olmalı.`),
    ],
    basla() { popped = null; },

    kare(ctx, { tips, box, q, now, bitti }) {
        const r = Math.min(box.w * 0.068, box.h * 0.135);
        const spots = [[0.15, 0.6], [0.24, 0.24], [0.38, 0.5], [0.62, 0.5], [0.76, 0.24], [0.85, 0.6]];
        const at = spots.map(([x, y], i) => ({
            x: box.x + box.w * x + Math.sin(now / 1700 + i * 2) * 7,
            y: box.y + box.h * y + Math.sin(now / 1300 + i * 1.3) * 10,
        }));

        const held = [], free = []; // balonu tutan ve boştaki parmaklar
        if (!bitti) {
            popped = null;
            for (const t of tips) {
                const i = at.findIndex((p) => Math.hypot(p.x - t.x, (p.y - t.y) * 0.9) < r * 1.2);
                if (i >= 0 && !held.includes(i)) held.push(i);
                if (i < 0) free.push(t);
            }
        } else {
            popped ??= { set: at.map((_, i) => i).filter((i) => bitti.anahtar.split("-").includes(String(i))), t: now };
        }

        at.forEach((p, i) => {
            const color = COLORS[i], on = held.includes(i);
            if (popped?.set.includes(i)) {
                const k = Math.min((now - popped.t) / 600, 1);
                for (let s = 0; s < 12 && k < 1; s++) {
                    const a = (s / 12) * 2 * Math.PI, d = r * (0.6 + k * 1.4);
                    ctx.beginPath();
                    ctx.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 13 * (1 - k), 0, 7);
                    ctx.fillStyle = s % 2 ? color : PAPER;
                    ctx.fill();
                }
                text(ctx, String(q.sayilar[i]), p.x, p.y, r * 0.95, color, 12);
                return;
            }
            const R = on ? r * 1.1 : r;
            ctx.globalAlpha = bitti ? 0.35 : 1;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y + R * 1.1);
            ctx.quadraticCurveTo(p.x + 14, p.y + R * 1.5, p.x - 4, p.y + R * 1.9);
            ctx.strokeStyle = PAPER;
            ctx.lineWidth = 4;
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, R, R * 1.12, 0, 0, 7);
            ctx.fillStyle = on ? PAPER : color;
            ctx.fill();
            ctx.lineWidth = on ? 10 : 5;
            ctx.strokeStyle = on ? color : PAPER;
            ctx.stroke();
            if (!on) {
                ctx.beginPath();
                ctx.ellipse(p.x - R * 0.42, p.y - R * 0.5, R * 0.13, R * 0.24, 0.6, 0, 7);
                ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
                ctx.fill();
            }
            text(ctx, String(q.sayilar[i]), p.x, p.y + 4, R * 0.86, on ? INK : "#ffffff", 0);
            ctx.globalAlpha = 1;
        });

        // Balondaki parmağa nokta çizilmez: sayıyı örtmesin, balon zaten parlıyor
        for (const t of free) disc(ctx, t.x, t.y, 9, "#00b8f0", 4);
        if (bitti) return null;
        const n = held.map((i) => q.sayilar[i]);
        if (n.length < 2) return n.length ? { bekle: true, goster: `${n[0]} ve ?` } : null;
        const { hesap, yaz } = OPS[q.op], value = hesap(...n);
        return {
            anahtar: [...held].sort().join("-"), dogru: value === q.hedef, deger: value, goster: n.join(" ve "),
            yer: { x: box.x + box.w / 2, y: box.y + box.h * 0.3 },
            yanlis: Number.isInteger(value) ? `${yaz(...n)} = ${value}, ${q.hedef} değil.` : `${yaz(...n)} tam bölünmez.`,
        };
    },
};
