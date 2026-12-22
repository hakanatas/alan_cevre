import { INK, PAPER, disc, line, pick, shuffle, stroke, text } from "./ortak.js";

const YELLOW = "#ffc91f";
const rad = (d) => (d * Math.PI) / 180;
const KINDS = {
    dar: { ad: "Dar açı", kural: "0° ile 90° arasındadır" },
    dik: { ad: "Dik açı", kural: "tam 90° olur" },
    genis: { ad: "Geniş açı", kural: "90° ile 180° arasındadır" },
    dogru: { ad: "Doğru açı", kural: "tam 180° olur" },
};
const kindOf = (a) => (a < 90 ? "dar" : a === 90 ? "dik" : a < 180 ? "genis" : "dogru");

let shown = null;   // ekrandaki yuvarlanmış açı
let last = null;    // doğru cevapta çizilecek son durum

// 5°'lik adımlar; 90° ve 180° mıknatıs gibi çeker (elle tam tutturmak zor)
function snap(raw) {
    if (Math.abs(raw - 90) <= 5) return (shown = 90);
    if (raw >= 173) return (shown = 180);
    if (shown !== null && Math.abs(raw - shown) < 3.5) return shown;
    return (shown = Math.max(5, Math.min(175, Math.round(raw / 5) * 5)));
}

function drawProtractor(ctx, v, r) {
    ctx.beginPath();
    ctx.arc(v.x, v.y, r, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = "rgba(253, 254, 248, 0.72)";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let d = 0; d <= 180; d += 5) {
        const long = d % 30 === 0 ? 30 : d % 10 === 0 ? 20 : 11;
        const c = Math.cos(rad(d)), s = Math.sin(rad(d));
        ctx.beginPath();
        ctx.moveTo(v.x + c * r, v.y - s * r);
        ctx.lineTo(v.x + c * (r - long), v.y - s * (r - long));
        ctx.lineWidth = d % 10 ? 2 : 3;
        ctx.stroke();
        if (d % 30 === 0) text(ctx, String(d), v.x + c * (r - 54), v.y - s * (r - 54) - (d % 180 ? 0 : 16), 26, INK, 0);
    }
}

export default {
    id: "aci",
    ad: "Açı Ustası",
    konu: "Açılar",
    renk: { ana: "#1d4ed8", vurgu: YELLOW, yazi: "#ffffff" },
    tut: 2500,
    ikon: `<svg viewBox="0 0 160 110"><path d="M22 92 A92 92 0 0 1 60 22 L100 92Z" fill="#ffc91f"/><path d="M58 18 100 92H14" fill="none" stroke="#1b2559" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="58" cy="18" r="10" fill="#fff" stroke="#1b2559" stroke-width="6"/><circle cx="14" cy="92" r="10" fill="#fff" stroke="#1b2559" stroke-width="6"/></svg>`,
    seviyeler: [
        {
            ad: "Açı çeşitleri",
            anlat: "İki işaret parmağın açının kolları. Kolları aç, kapat ve istenen açıyı yap!",
            sorular: () => shuffle(["dar", "dik", "genis", "dogru"]).map((t) => ({
                ust: "Şu açıyı yap", soru: KINDS[t].ad, tur: t,
                ipucu: `${KINDS[t].ad} ${KINDS[t].kural}.`,
                sonuc: (a) => `${a}°: ${KINDS[t].ad.toLocaleLowerCase("tr")} ${KINDS[t].kural}`,
            })),
        },
        {
            ad: "İletki",
            anlat: "Bir kol 0° çizgisinde duruyor. Öteki kolu tek parmağınla çevir, iletkiyi oku!",
            sorular: () => shuffle([30, 40, 50, 60, 70, 110, 120, 130, 140, 150]).slice(0, 4).map((d) => ({
                ust: "İletkide göster", soru: `${d}°`, derece: d, pay: 5, iletki: true,
                ipucu: `0°'den başla, ${d}° çizgisine kadar aç.`,
                sonuc: () => `${d}°, ${KINDS[kindOf(d)].ad.toLocaleLowerCase("tr")}dır`,
            })),
        },
        {
            ad: "Göz kararı",
            anlat: "İletki yok! Açıyı iki parmağınla tahmin ederek yap. 10° yakını doğru sayılır.",
            sorular: () => shuffle([pick([30, 45]), 60, pick([90, 100]), pick([120, 135]), 150]).slice(0, 4).map((d) => ({
                ust: "Tahminle yap", soru: `${d}°`, derece: d, pay: 10,
                ipucu: d < 90 ? "Dik açıdan daha dar olmalı." : d === 90 ? "Kitabın köşesini düşün." : "Dik açıdan daha geniş olmalı.",
                sonuc: (a) => (a === d ? `Tam ${d}°!` : `${a}° yaptın, hedef ${d}°: çok yakın!`),
            })),
        },
    ],
    basla() { shown = last = null; },

    kare(ctx, { tips, box, q, bitti }) {
        const v = { x: box.x + box.w / 2, y: box.y + box.h * 0.8 };
        const r = Math.min(box.h * 0.66, box.w * 0.34);
        if (q.iletki) drawProtractor(ctx, v, r);

        if (!bitti) {
            last = null;
            const angleOf = (t) => {
                const d = (Math.atan2(v.y - t.y, t.x - v.x) * 180) / Math.PI;
                return d >= 0 ? d : d > -90 ? 0 : 180; // köşenin altına inen parmak yatay sayılır
            };
            const far = tips.filter((t) => Math.hypot(t.x - v.x, t.y - v.y) > 80);
            if (q.iletki && far.length) {
                // Köşeye en uzak parmak kolu çevirir; öteki el karışmaz
                const t = far.reduce((a, b) => (Math.hypot(a.x - v.x, a.y - v.y) > Math.hypot(b.x - v.x, b.y - v.y) ? a : b));
                last = { a0: 0, a1: angleOf(t), tip: t };
            } else if (!q.iletki && far.length === 2) {
                const [a, b] = far.map(angleOf).sort((x, y) => x - y);
                last = { a0: a, a1: b, tip: { x: v.x, y: v.y - r * 0.34 - 120 } };
            }
        }
        if (!last) {
            shown = null;
            disc(ctx, v.x, v.y, 14, YELLOW);
            if (q.iletki) line(ctx, v.x, v.y, v.x + r, v.y, INK, 10);
            return null;
        }

        const deg = bitti ? shown : snap(last.a1 - last.a0);
        const arc = r * 0.34;
        ctx.beginPath();
        ctx.moveTo(v.x, v.y);
        if (deg === 90) {
            // Dik açı kare işaretiyle gösterilir
            const s = arc * 0.7, p = rad(last.a0), k = rad(last.a0 + 90);
            ctx.lineTo(v.x + Math.cos(p) * s, v.y - Math.sin(p) * s);
            ctx.lineTo(v.x + (Math.cos(p) + Math.cos(k)) * s, v.y - (Math.sin(p) + Math.sin(k)) * s);
            ctx.lineTo(v.x + Math.cos(k) * s, v.y - Math.sin(k) * s);
        } else {
            ctx.arc(v.x, v.y, arc, -rad(last.a0), -rad(last.a1), true);
        }
        ctx.closePath();
        ctx.fillStyle = YELLOW;
        ctx.globalAlpha = 0.9;
        ctx.fill();
        ctx.globalAlpha = 1;
        const end = (d, len) => [v.x + Math.cos(rad(d)) * len, v.y - Math.sin(rad(d)) * len];
        stroke(ctx, (c) => {
            c.moveTo(...end(last.a0, r * 1.02));
            c.lineTo(v.x, v.y);
            c.lineTo(...end(last.a1, r * 1.02));
        }, INK, 11);
        disc(ctx, v.x, v.y, 11, PAPER, 6);

        const gizli = q.derece !== undefined && !bitti;
        if (!gizli) text(ctx, `${deg}°`, ...end((last.a0 + last.a1) / 2, arc + 48), 46);

        const ok = q.tur ? kindOf(deg) === q.tur : Math.abs(deg - q.derece) <= q.pay;
        return {
            anahtar: deg, dogru: ok, yer: last.tip, deger: deg,
            goster: gizli ? "?" : `${deg}°`,
            yanlis: q.tur
                ? `Bu ${deg}°, yani ${KINDS[kindOf(deg)].ad.toLocaleLowerCase("tr")}.`
                : `Bu ${deg}°. ${deg < q.derece ? "Biraz daha aç." : "Biraz daha kapat."}`,
        };
    },
};
