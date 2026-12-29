// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* Draws in the screen's own 1920 x 720 px on the kit's recorder (1600 wide), moved and scaled a page at a time; the theme's panels, lettering and
 * lines. Colours: '#rrggbb', '#rrggbbaa' or [r, g, b, a]. */
const { OP, pack } = require('./kit/record');
const S = 1600 / 1920, SEEN = new Map();
const col = (c) => {
    if (typeof c !== 'string') return c;
    let v = SEEN.get(c);
    if (!v) { if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]; v = [1, 3, 5, 7].map((i) => (i < c.length ? parseInt(c.slice(i, i + 2), 16) : 255)); if (SEEN.size < 500) SEEN.set(c, v); }
    return v;
};
const fade = (c, a) => { const v = col(c); return [v[0], v[1], v[2], Math.round(a <= 1 ? a * 255 : a)]; };
const mix = (a, b, t) => { const p = col(a), q = col(b); return [0, 1, 2, 3].map((i) => Math.round(p[i] + (q[i] - p[i]) * t)); };
const clamp = (v, a, b) => Math.max(a === undefined ? 0 : a, Math.min(b === undefined ? 1 : b, v));

class Pen {
    constructor(cv, th, art) { this.cv = cv; this.th = th; this.art = art; this.k = 1; this.ox = 0; this.oy = 0; this.live = true; this.al = 1; }
    at(k, ox, oy) { this.k = k; this.ox = ox; this.oy = oy; return this; }
    X(x) { return (x * this.k + this.ox) * S; }
    Y(y) { return (y * this.k + this.oy) * S; }
    Z(v) { return v * this.k * S; }
    alpha(a) { this.al = a; this.cv.alpha(a); }

    rect(x, y, w, h, c) { this.cv.fillRect(this.X(x), this.Y(y), this.Z(w), this.Z(h), col(c)); }
    round(x, y, w, h, r, c) { this.cv.roundRect(this.X(x), this.Y(y), this.Z(w), this.Z(h), this.Z(r), col(c)); }
    line(p, c, w) { const q = pack(col(c)), z = Math.max(.8, this.Z(w || 2)); for (let i = 1; i < p.length; i++) this.cv.line(this.X(p[i - 1][0]), this.Y(p[i - 1][1]), this.X(p[i][0]), this.Y(p[i][1]), z, q); }
    dash(x0, y0, x1, y1, c, w, on, off) { const L = Math.hypot(x1 - x0, y1 - y0), dx = (x1 - x0) / L, dy = (y1 - y0) / L; for (let d = 0; d < L; d += on + off) { const e = Math.min(L, d + on); this.line([[x0 + dx * d, y0 + dy * d], [x0 + dx * e, y0 + dy * e]], c, w); } }
    circle(x, y, r, c) { this.cv.arc(this.X(x), this.Y(y), 0, this.Z(r), 0, 360, col(c)); }
    ring(x, y, r, w, c, a0, a1, o) { this.cv.arc(this.X(x), this.Y(y), this.Z(r - w / 2), this.Z(r + w / 2), a0 === undefined ? 0 : a0, a1 === undefined ? 360 : a1, col(c), o); }
    picture(p, x, y, w, h) { if (p) this.cv.picture(p.id, this.X(x), this.Y(y), this.Z(w), this.Z(h), 0); }
    /* a soft light round x, y */
    glow(x, y, rx, ry, c, a) { if (this.th.pix) return; const p = this.art.light(c); this.alpha(a); this.picture(p, x - rx, y - ry, rx * 2, ry * 2); this.alpha(1); }

    /* triangles with a colour at each corner: [[x, y, colour] x 3n] */
    tris(v) {
        const cv = this.cv, n = v.length / 3;
        if (!n) return;
        cv._grow(2 + n * 9);
        let i = cv.n; const f = cv.f, u = cv.u;
        u[i++] = OP.TRIS; u[i++] = n;
        for (const p of v) { f[i++] = this.X(p[0]); f[i++] = this.Y(p[1]); u[i++] = pack(p[2]); }
        cv.n = i;
    }
    /* a shape whose rows are each one piece, coloured by fn(x, y); cuts: rows where the colour's slope changes */
    fill(p, fn, cuts) {
        const ys = Array.from(new Set(p.map((q) => q[1]).concat(cuts || []))).sort((a, b) => a - b), v = [];
        const row = (y, up) => { let a = Infinity, b = -Infinity; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length], lo = Math.min(q[1], r[1]), hi = Math.max(q[1], r[1]); if (lo === hi || (up ? !(lo <= y && hi > y) : !(lo < y && hi >= y))) continue; const x = q[0] + (r[0] - q[0]) * (y - q[1]) / (r[1] - q[1]); a = Math.min(a, x); b = Math.max(b, x); } return [a, b]; };
        for (let i = 1; i < ys.length; i++) {
            const y0 = ys[i - 1], y1 = ys[i], t = row(y0, true), b = row(y1, false);
            if (!(t[1] >= t[0]) || !(b[1] >= b[0])) continue;
            const A = [t[0], y0, fn(t[0], y0)], B = [t[1], y0, fn(t[1], y0)], C = [b[1], y1, fn(b[1], y1)], D = [b[0], y1, fn(b[0], y1)];
            v.push(A, B, C, A, C, D);
        }
        this.tris(v);
    }
    /* what is under a trace, fading down to base */
    under(p, base, c0, c1, top) { const v = [], at = (y) => mix(c0, c1, clamp((y - top) / (base - top))), z = at(base); for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], A = [a[0], a[1], at(a[1])], B = [b[0], b[1], at(b[1])], C = [b[0], base, z], D = [a[0], base, z]; v.push(A, B, C, A, C, D); } this.tris(v); }

    shape(x, y, w, h, c) {
        switch (this.th.cut) {
        case 'slant': return [[x + c * 1.1, y], [x + w, y], [x + w, y + h - c], [x + w - c * .8, y + h], [x, y + h], [x, y + Math.min(h - 1, c * 1.6)]];
        case 'chev': return [[x + c * .7, y], [x + w - c * .7, y], [x + w, y + h / 2], [x + w - c * .7, y + h], [x + c * .7, y + h], [x, y + h / 2]];
        case 'hex': { const q = Math.min(c * 1.5, h * .4); return [[x + c, y], [x + w - c, y], [x + w, y + q], [x + w, y + h - q], [x + w - c, y + h], [x + c, y + h], [x, y + h - q], [x, y + q]]; }
        case 'plate': return [[x + c, y], [x + w * .36, y], [x + w * .36 + c * .5, y + c * .4], [x + w, y + c * .4], [x + w, y + h - c], [x + w - c, y + h], [x, y + h], [x, y + c]];
        default: return null;
        }
    }
    edge(x, y, w, h, c, z, fn) { const p = this.shape(x, y, w, h, c); if (!p) { this.cv.strokeRoundRect(this.X(x), this.Y(y), this.Z(w), this.Z(h), this.Z(c * .7), this.Z(z), col(fn(x, y))); return; } for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; this.line([a, b], fn((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), z); } }
    face(x, y, w, h, c, col0) { const p = this.shape(x, y, w, h, c); if (p) this.fill(p, () => col(col0)); else this.round(x, y, w, h, c * .7, col0); }
    /* a panel with some thickness: a lit upper edge, darker below; o.on: chosen, in the theme's colour */
    panel(x, y, w, h, o) {
        o = o || {};
        const th = this.th, c = o.c || 26;
        if (th.pix) { const b = 6; this.rect(x + b, y, w - 2 * b, h, th.ink); this.rect(x, y + b, w, h - 2 * b, th.ink); this.rect(x + b, y + b, w - 2 * b, h - 2 * b, o.on ? '#8ebb12' : th.pan); return; }
        if (!o.flat) { const p = this.art.light(o.on ? th.acc : '#000000'), m = o.on ? 26 : 44; this.alpha(o.on ? .5 : .75); this.picture(p, x - m, y - m + (o.on ? 0 : 16), w + 2 * m, h + 2 * m); this.alpha(1); }
        const mid = y + h * .5, sheen = (Y) => .10 * clamp(1 - (Y - y) / (h * .5));
        const fn = o.on ? (X, Y) => mix(mix(th.ac2, fade(th.ac2, .72), clamp(((X - x) / w + (Y - y) / h) / 2)), '#ffffff', sheen(Y)) : (X, Y) => { const a = mix(th.pan, fade(th.pan, .80), clamp((Y - y) / h)), s = sheen(Y); return [Math.round(a[0] + (255 - a[0]) * s), Math.round(a[1] + (255 - a[1]) * s), Math.round(a[2] + (255 - a[2]) * s), a[3]]; };
        const p = this.shape(x, y, w, h, c);
        if (p) this.fill(p, fn, [mid]); else this.cv.card(this.X(x), this.Y(y), this.Z(w), this.Z(h), this.Z(c * .7), [[0, fn(x, y)], [.5, fn(x, mid)], [1, fn(x, y + h)]]);
        if (th.cut === 'plate' && !o.on) for (let i = 1; i < 8; i++) this.line([[x + i * w / 8 - 40, y + h - 4], [x + i * w / 8 + 30, y + h * .3]], '#ffffff10', 1.5);
        this.edge(x, y, w, h, c, o.on ? 3 : 2, (X, Y) => { const t = clamp(((X - x) / w + (Y - y) / h) / 2); return t < .5 ? mix(o.on ? th.acc : th.edge, fade(th.edge, .25), t * 2) : mix(fade(th.edge, .25), fade(th.edge, .6), t * 2 - 1); });
    }

    font(num, bold) { return 'bcse_' + (num ? this.th.num : this.th.pix ? 'pix' : bold ? 'saira7' : 'saira5'); }
    _text(s, x, y, z, c, al, f, max) {
        const o = { literal: true, font: f, align: al || 'left' }; let q = this.Z(z);
        if (max) { const w = this.cv.textWidth(s, q, o), m = this.Z(max); if (w > m) q *= Math.max(.6, m / w); }
        return this.cv.text(s, this.X(x), this.Y(y), q, col(c), o) / this.k / S;
    }
    /* words; w: 500 for the quiet ones; max: as wide as it may get */
    tx(s, x, y, z, c, al, w, max) { return this._text(String(s), x, y, this.th.pix ? z * .63 : z, c || this.th.ink, al, this.font(false, w !== 500), max); }
    width(s, z) { const q = this.th.pix ? z * .63 : z; return this.cv.textWidth(String(s), this.Z(q), { literal: true, font: this.font(false, true) }) / this.k / S; }
    /* a figure in the theme's own lettering */
    num(s, x, y, z, c, al, max) { const f = this.th.num; if (f === 'dig' && /[^0-9.,:+\-% AWDRPNSM]/.test(s)) return this.tx(s, x, y, z, c, al, 700, max); return this._text(String(s), x, y, f === 'mich' ? z * .74 : f === 'dig' ? z * .6 : z, c || this.th.ink, al, this.font(true), max); }
    /* figure and unit on one line; no figure: -- */
    val(v, u, x, y, z, al, c) {
        const th = this.th;
        if (v === null || v === undefined) { this.num('--', x, y, z, th.dim, al); return; }
        if (u === '°') {
            const q = z * (th.num === 'mich' ? .56 : th.pix ? .5 : .6), r = Math.max(4, z * .085), right = al === 'right', w = this.num(v, right ? x - r * 3 : x, y, z, c, al), cx = right ? x - r : x + w + r + 9;
            if (th.pix) { this.rect(cx - r, y - q, r * 2, r * 2, c || th.ink); this.rect(cx - r / 2, y - q + r / 2, r, r, th.pan); } else this.ring(cx, y - q, r, Math.max(3, z * .065), c || th.ink);
            return;
        }
        const uz = Math.max(26, z * .5);
        if (al === 'right') { const w = u ? this.tx(u, x, y, uz, th.dim, 'right', 500) + 10 : 0; this.num(v, x - w, y, z, c, 'right'); } else { const w = this.num(v, x, y, z, c); if (u) this.tx(u, x + w + 10, y, uz, th.dim, 'left', 500); }
    }
    /* what a tap or the controller can press */
    hit(x, y, w, h, key, run, turn, hold) { if (this.live) this.cv.target(this.X(x), this.Y(y), this.Z(w), this.Z(h), run || (() => {}), key, 12, turn, hold); }
}
module.exports = { Pen, col, fade, mix, clamp, S };
