// Oyunların paylaştığı küçük yardımcılar: rastgele seçim, metin ve çizim.

export const INK = "#1b2559";
export const PAPER = "#fdfef8";

export const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// Aynı seviyede aynı soru iki kez gelmesin. make() bir soru üretir, soruyu ayırt eden q.id'dir.
export function distinct(count, make) {
    const out = new Map();
    for (let i = 0; i < 300 && out.size < count; i++) {
        const q = make();
        out.set(q.id, q);
    }
    return [...out.values()];
}

export const frac = (n, d) => `<span class="kesir"><b>${n}</b><b>${d}</b></span>`;

// --- Çizim: beyaz kenarlı "çıkartma" görünümü kamera görüntüsünün üstünde her zaman seçilir ---
export function stroke(ctx, path, color, width, edge = 5) {
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    path(ctx);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = width + edge * 2;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
}

export function line(ctx, x1, y1, x2, y2, color, width) {
    stroke(ctx, (c) => { c.moveTo(x1, y1); c.lineTo(x2, y2); }, color, width);
}

export function disc(ctx, x, y, r, color, edge = 5) {
    ctx.beginPath();
    ctx.arc(x, y, r + edge, 0, 7);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = color;
    ctx.fill();
}

export function text(ctx, str, x, y, size, color = INK, edge = 8) {
    ctx.font = `800 ${size}px Grandstander, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    if (edge) {
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = edge;
        ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
}
