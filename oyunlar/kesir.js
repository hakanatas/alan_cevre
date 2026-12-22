import { INK, PAPER, disc, distinct, frac, line, pick, rand, shuffle, stroke, text } from "./ortak.js";

const GREEN = "#0b7a53";
const LIME = "#d7f205";
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

let tick = null; // parmağın gösterdiği çizgi

// Parçalardan sayı yazımı: 7/4 → 1 tam 3/4
function label(i, parts, ondalik) {
    if (ondalik) return i % 10 ? `0,${i}` : String(i / 10);
    const whole = Math.floor(i / parts), rest = i % parts;
    if (!rest) return String(whole);
    return (whole ? `${whole} ` : "") + frac(rest, parts);
}

export default {
    id: "kesir",
    ad: "Kesir Yolu",
    konu: "Kesirler ve ondalık gösterim",
    renk: { ana: GREEN, vurgu: LIME, yazi: "#ffffff" },
    tut: 2500,
    ikon: `<svg viewBox="0 18 160 90"><path d="M12 78H148" stroke="#1b2559" stroke-width="9" stroke-linecap="round"/><path d="M12 62V94M46 66V90M80 66V90M114 66V90M148 62V94" stroke="#1b2559" stroke-width="7" stroke-linecap="round"/><path d="M12 70Q29 34 46 70M46 70Q63 34 80 70M80 70Q97 34 114 70" fill="none" stroke="#d7f205" stroke-width="8" stroke-linecap="round"/><circle cx="114" cy="78" r="12" fill="#d7f205" stroke="#1b2559" stroke-width="6"/></svg>`,
    seviyeler: [
        {
            ad: "Kesri bul",
            anlat: "Sayı doğrusunda kesrin yerini parmağınla göster. Önce parçaları say!",
            sorular: () => distinct(3, () => {
                const d = rand(3, 8), n = rand(1, d - 1);
                return { id: `${n}/${d}`, n, d };
            }).map(({ n, d }) => ({
                ust: "Yerini göster", soru: frac(n, d), hedef: n, parca: d, son: 1,
                ipucu: `0 ile 1 arası ${d} eşit parça. 0'dan başlayıp ${n} parça say.`,
                sonuc: () => `${d} eşit parçanın ${n} tanesi`,
            })),
        },
        {
            ad: "Denk kesir",
            anlat: "Çizgiler başka parçalara bölünmüş! Aynı yere gelen denk kesri bul.",
            sorular: () => distinct(3, () => {
                const parts = pick([6, 8, 10, 12]), t = rand(1, parts - 1), g = gcd(t, parts);
                return g > 1 ? { id: `${t / g}/${parts / g}`, t, parts, g } : { id: "1/2", t: 4, parts: 8, g: 4 };
            }).map(({ t, parts, g }) => ({
                ust: "Yerini göster", soru: frac(t / g, parts / g), hedef: t, parca: parts, son: 1,
                ipucu: `Doğru ${parts} parçaya bölünmüş. ${parts / g} × ${g} = ${parts}, payı da ${g} ile çarp.`,
                sonuc: () => `${frac(t / g, parts / g)} = ${frac(t, parts)}`,
            })),
        },
        {
            ad: "Tam sayılı kesir",
            anlat: "Doğru artık 3'e kadar uzuyor. Önce tam kısmı geç, sonra parçaları say!",
            sorular: () => distinct(3, () => {
                const d = pick([2, 3, 4, 5]), w = rand(1, 2), n = rand(1, d - 1);
                return { id: `${w} ${n}/${d}`, w, n, d };
            }).map(({ w, n, d }) => ({
                ust: "Yerini göster", soru: `${w} ${frac(n, d)}`, hedef: w * d + n, parca: d, son: 3,
                ipucu: `Önce ${w}'${w === 1 ? "e" : "ye"} git, sonra ${n} parça daha ilerle.`,
                sonuc: () => `${w} tam ve ${frac(n, d)} = ${frac(w * d + n, d)}`,
            })),
        },
        {
            ad: "Ondalık ve yüzde",
            anlat: "0 ile 1 arası 10 parça. Her parça 0,1, yani %10!",
            sorular: () => shuffle([1, 2, 3, 4, 6, 7, 8, 9]).slice(0, 3).map((t, i) => ({
                ust: "Yerini göster", soru: i % 2 ? `%${t * 10}` : `0,${t}`, hedef: t, parca: 10, son: 1, ondalik: true,
                ipucu: i % 2 ? `%${t * 10}, 100 parçanın ${t * 10} tanesidir. Her aralık %10.` : `0,${t} onda ${t} demektir: ${frac(t, 10)}.`,
                sonuc: () => `0,${t} = ${frac(t, 10)} = %${t * 10}`,
            })),
        },
    ],
    basla() { tick = null; },

    kare(ctx, { tips, box, q, bitti }) {
        const x0 = box.x + box.w * 0.13, x1 = box.x + box.w * 0.87, y = box.y + box.h * 0.5;
        const count = q.parca * q.son, step = (x1 - x0) / count;
        const at = (i) => x0 + i * step;

        // Yalnızca doğruya yakın parmak sayılır: çocuk elini uzakta tutup düşünebilir
        const tip = bitti ? null : tips.filter((t) => Math.abs(t.y - y) < box.h * 0.2 && t.x > x0 - 50 && t.x < x1 + 50)
            .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
        if (tip) {
            const v = (tip.x - x0) / step;
            if (tick === null || Math.abs(v - tick) > 0.62) tick = Math.max(0, Math.min(count, Math.round(v)));
        } else if (!bitti) {
            tick = null;
        }

        if (tick !== null) {
            // 0'dan parmağa kadar parça parça zıplama yayları
            const h = Math.min(step * 0.55, 60);
            stroke(ctx, (c) => {
                for (let i = 0; i < tick; i++) {
                    c.moveTo(at(i) + 4, y - 26);
                    c.quadraticCurveTo(at(i) + step / 2, y - 26 - h * 2, at(i + 1) - 4, y - 26);
                }
            }, GREEN, 7);
        }
        line(ctx, x0 - 26, y, x1 + 26, y, INK, 10);
        for (let i = 0; i <= count; i++) {
            const tam = i % q.parca === 0;
            line(ctx, at(i), y - (tam ? 26 : 16), at(i), y + (tam ? 26 : 16), INK, tam ? 8 : 5);
            if (tam) text(ctx, String(i / q.parca), at(i), y + 64, 48);
        }
        if (tick === null) return null;
        disc(ctx, at(tick), y, 17, LIME, 6);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.stroke();
        if (tip) {
            ctx.setLineDash([4, 12]);
            line(ctx, tip.x, tip.y, at(tick), y, PAPER, 4);
            ctx.setLineDash([]);
        }
        return {
            anahtar: tick, dogru: tick === q.hedef, deger: tick, goster: bitti ? label(tick, q.parca, q.ondalik) : "?",
            yer: { x: at(tick), y: y - 26 - Math.min(step * 0.55, 60) - 60 },
            yanlis: `Burası ${label(tick, q.parca, q.ondalik)}. ${tick < q.hedef ? "Daha ileri git." : "Geri gel."}`,
        };
    },
};
