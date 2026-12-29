// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Engine's pictures (art_engine.pack, tools/engine_art/bake.py), coloured for the theme as they are read.
 * The renderer holds at most 32 MiB of an app's pictures: here at most CAP, the ones a page shows, and the oldest makes room. The app itself keeps
 * none: a picture is read from the pack, sent, and forgotten; after the renderer restarts it is read again. At most one is read a frame, so a
 * page opens at once and its moving parts fill in. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { setImage, imageById } = require('./kit/record');
const CAP = 27 * 1024 * 1024, SLOTS = 48, FIRST = 100, NONE = new Uint8Array(4), N = 16;
const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const LCD = [[9, 47, 11], [36, 80, 23], [98, 148, 32], [142, 187, 18], [199, 244, 57]];
const word = (r, g, b, a) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

class Art {
    constructor(display, log, file) {
        this.display = display; this.log = log;
        this.fd = fs.openSync(file || path.join(__dirname, 'art_engine.pack'), 'r');
        const n = this._read(0, 4).readUInt32LE(0), head = JSON.parse(this._read(4, n).toString('utf8'));
        this.at = 4 + n; this.index = head.pictures; this.anchors = head.anchors;
        this.slots = []; for (let i = 0; i < SLOTS; i++) this.slots.push({ id: FIRST + i, key: null, bytes: 0, used: -9, blank: true });
        this.by = new Map(); this.frame = 0; this.left = 1; this.waiting = false; this.gone = []; this.total = 0;
    }
    _read(at, n) { const b = Buffer.allocUnsafe(n); if (fs.readSync(this.fd, b, 0, n, at) !== n) throw new Error('art_engine.pack is cut short'); return b; }

    /* before a frame: cv, the drawing the emptied pictures go away with */
    begin(cv) { this.frame++; this.left = 1; this.waiting = false; for (const id of this.gone) cv.images.add(id); this.gone = []; }
    /* after it is sent: the renderer has them */
    end() { for (const s of this.slots) { const im = imageById.get(s.id); if (im && im.data && im.data !== NONE && this._sent(s.id, im)) im.data = null; } }
    _sent(id, im) { const g = this.display.gpu; return !!(g && g.sent && g.sent.image && g.sent.image.get(id) === im.ver); }

    /* the picture in the theme's colours: { id, w, h, ax, ay, aw, ah } (where it is in the whole render), or null: not read yet. must: now, whatever it costs */
    get(name, th, must) {
        const e = this.index[name], key = th.id + ':' + name;
        if (!e) return null;
        let s = this.by.get(key), im = s && imageById.get(s.id);
        if (s && !im.data && !this._sent(s.id, im)) { if (!this._turn(must)) return null; setImage(s.id, e[2], e[3], this._make(name, e, th)); }
        if (!s) {
            if (!this._turn(must)) return null;
            s = this._room(e[2] * e[3] * 4);
            if (!s) return null;
            s.key = key; s.bytes = e[2] * e[3] * 4; s.blank = false; this.total += s.bytes; this.by.set(key, s);
            setImage(s.id, e[2], e[3], this._make(name, e, th));
        }
        s.used = this.frame;
        return { id: s.id, w: e[2], h: e[3], ax: e[5], ay: e[6], aw: e[7], ah: e[8] };
    }
    has(name, th) { return this.by.has(th.id + ':' + name); }
    /* a soft round light in one colour */
    light(c) { const key = 'light:' + c; if (!this.index[key]) this.index[key] = [0, 0, 96, 96, 'l', 0, 0, 1, 1, c]; return this.get(key, { id: '' }, true); }
    _turn(must) { if (must) return true; if (this.left > 0) { this.left--; return true; } this.waiting = true; return false; }
    _room(bytes) {
        let free = this.slots.find((s) => !s.key);
        while (!free || this.total + bytes > CAP) {
            const old = this.slots.filter((s) => s.key && s.used < this.frame - 1).sort((a, b) => a.used - b.used)[0];
            if (!old) return this.total + bytes > CAP ? null : free || null;
            this.by.delete(old.key); this.total -= old.bytes; old.key = null; old.bytes = 0; old.blank = true;
            setImage(old.id, 1, 1, NONE); this.gone.push(old.id); free = free || old;
        }
        this.gone = this.gone.filter((id) => id !== free.id);
        return free;
    }

    _make(name, e, th) {
        const w = e[2], h = e[3], out = new Uint32Array(w * h), px = new Uint8Array(out.buffer);
        if (e[4] === 'l') {
            const c = rgb(e[9]);
            for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) { const d = Math.hypot(x - w / 2 + .5, y - h / 2 + .5) / (w / 2), a = d >= 1 ? 0 : Math.pow(1 - d, 1.7); out[p] = word(c[0] * a, c[1] * a, c[2] * a, a * 255); }
            return px;
        }
        const raw = zlib.inflateSync(this._read(this.at + e[0], e[1]));
        if (e[4] === 'a') {                                        // light: the accent, white where it is brightest
            const c = name === 'smk' ? [128, 119, 112] : rgb(th.pix ? '#c7f439' : th.acc), lut = new Uint32Array(256);
            for (let v = 0; v < 256; v++) { const a = v / 255, k = name === 'smk' ? 0 : Math.max(0, v - 215) / 150; lut[v] = word((c[0] + (255 - c[0]) * k) * a, (c[1] + (255 - c[1]) * k) * a, (c[2] + (255 - c[2]) * k) * a, v); }
            for (let i = 0; i < out.length; i++) out[i] = lut[raw[i]];
            return px;
        }
        const pic = raw.subarray(1024), pre = (r, g, b, a) => word(r * a / 255 + .5, g * a / 255 + .5, b * a / 255 + .5, a);
        if (th.pix) {                                              // the green LCD: five shades on a coarse grid
            const S = name === 'logo' ? 2 : 3, lev = new Float32Array(256);
            for (let i = 0; i < 256; i++) { const q = i * 4, on = (v) => Math.max(0, Math.min(1, (v / 255 * 1.75 - .5) * 1.15 + .5)); lev[i] = raw[q + 3] < 110 ? -1 : (on(raw[q]) * .35 + on(raw[q + 1]) * .5 + on(raw[q + 2]) * .15) * 4.4; }
            const L = LCD.map((c) => word(c[0], c[1], c[2], 255));
            for (let y = 0; y < h; y += S) for (let x = 0; x < w; x += S) {
                const v = lev[pic[Math.min(h - 1, y + 1) * w + Math.min(w - 1, x + 1)]];
                if (v < 0) continue;
                const c = name === 'logo' ? L[0] : L[Math.max(0, Math.min(4, Math.round(v + (((x + y) / S) % 2 ? .22 : -.22))))];
                for (let j = y; j < Math.min(h, y + S); j++) for (let i = x; i < Math.min(w, x + S); i++) out[j * w + i] = c;
            }
            return px;
        }
        if (/^(ex|en|tu|dr)/.test(name) && th.tint) {               // a render: the theme's light from the left, its second from the right
            const t0 = rgb(th.tint[0]), t1 = rgb(th.tint[1]), lut = new Uint32Array(N * N * 256), done = new Uint8Array(N * N);
            const fill = (l) => { done[l] = 1; const k0 = Math.floor(l / N) / (N - 1) * .22, k1 = (l % N) / (N - 1) * .22, on = (v, i) => { v = v * (1 - k0) + t0[i] * k0; return v * (1 - k1) + t1[i] * k1; }; for (let i = 0; i < 256; i++) { const q = i * 4; lut[l * 256 + i] = pre(on(raw[q], 0), on(raw[q + 1], 1), on(raw[q + 2], 2), raw[q + 3]); } };
            const W = 1 / e[7], H = 1 / e[8], B = 4;
            for (let y = 0; y < h; y += B) for (let x = 0; x < w; x += B) {
                const u = e[5] + x / w / W, v = e[6] + y / h / H;    // in the whole render, 0 to 1
                const a = 1 - (u * .6 + v * .5) / .61, b = 1 - ((1 - u) * .5 + (v - .2) * .5) / .5, l = Math.round(Math.max(0, Math.min(1, a)) * (N - 1)) * N + Math.round(Math.max(0, Math.min(1, b)) * (N - 1)), o = l * 256;
                if (!done[l]) fill(l);
                for (let j = y, je = Math.min(h, y + B); j < je; j++) for (let i = j * w + x, ie = j * w + Math.min(w, x + B); i < ie; i++) out[i] = lut[o + pic[i]];
            }
            return px;
        }
        const lut = new Uint32Array(256);
        for (let i = 0; i < 256; i++) { const q = i * 4; lut[i] = pre(raw[q], raw[q + 1], raw[q + 2], raw[q + 3]); }
        for (let i = 0; i < out.length; i++) out[i] = lut[pic[i]];
        return px;
    }
}
module.exports = { Art, CAP };
