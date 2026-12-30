// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Engine's pages, drawn in 1920 x 720: the car, the exhaust flap, the engine map, xDrive, the readings, the cylinders, the runs, the settings.
 * One page is one control: the part itself, what it is doing, and what the owner may choose. A value the car does not give shows as -- . */
const { Pen, fade, mix, clamp } = require('./pen');
const { T } = require('./themes');
const W = 1920, H = 720, FIT = { k: .84, x: 6, y: 22 }, LEFT = { k: .9, x: 4, y: 0 }, RIGHT = { k: .9, x: 186, y: 0 }, BAR = { x: 48, y: 640, w: 1824, h: 74 }, GREEN = '#6fe0a0';
const WORDS = ['Home', 'Exhaust', 'Map', 'xDrive', 'Vitals', 'Cylinders', 'Performance', 'Settings'];
const NAMES = ['car', 'exhaust', 'map', 'xdrive', 'vitals', 'cylinders', 'runs', 'settings'];
const FL = { CLOSED: ['Closed', 'Quiet', 0], OEM: ['Factory', 'The car decides', 2.4], OPEN: ['Open', 'Full sound', 6], DRIVE: ['Drive mode', 'Sport opens, Eco Pro closes', 6] };
const f0 = (v, d) => (v === null || v === undefined ? null : v.toFixed(d || 0));
const thou = (v) => String(v).replace(/\B(?=(\d{3})+$)/g, ',');

class Pages {
    /* o: art, go(page), act (what a press does), set (settings) */
    constructor(o) { Object.assign(this, o); this.flapPos = null; this.glow = {}; this.crank = 0; this.turn = 0; this.hold = null; this.ask = null; this.slide = null; }

    /* everything on the screen. s: { th, page, shown, now, dt, v (Machine.view()), hist, motion, demo } */
    draw(cv, s) {
        const p = this.p = new Pen(cv, s.th, this.art), th = s.th;
        this.s = s; this.th = th; this.v = s.v; this.moving = false;
        this.PX = th.full ? 1408 : 1262; this.PW = th.full ? 474 : 606;
        const n = s.now;
        p.rect(0, 0, W, H, th.bg);
        if (th.pix) for (let y = 0; y < H; y += 8) p.rect(0, y, W, 2, '#bdea33'); else { p.picture(this.art.get('g0_' + th.id, th, true), 0, 0, W / 2, H); p.picture(this.art.get('g1_' + th.id, th, true), W / 2, 0, W / 2, H); }
        if (th.coast) p.rect(0, 0, W, H, fade(th.bg, .56 * clamp(s.shown)));        // (Home shows the coast; behind the other pages it is dark enough to read on)
        this.air(p, th, s);
        this._step(s);
        p.live = true; p.at(1, 0, 0); const bw = BAR.w / NAMES.length;
        for (let i = 0; i < NAMES.length; i++) p.hit(BAR.x + i * bw, BAR.y - 6, bw, BAR.h + 12, 'page:' + i, () => this.go(i));        // (first: a press down there is always the bar's)
        for (let i = 0; i < NAMES.length; i++) {
            const o = (i - s.shown) * H;
            if (Math.abs(o) >= H - 1) continue;
            this.off = o; p.live = i === s.page && Math.abs(o) < 200;
            this.fit(true); this[NAMES[i]](p, th, this.v, n);
        }
        p.live = true; p.at(1, 0, 0);
        this.bar(p, th, s, bw);
        if (s.demo) { p.round(1764, 6, 96, 30, th.pix ? 0 : 6, th.hot); p.tx('DEMO', 1812, 30, 26, th.pix ? '#c7f439' : '#101010', 'center'); }
        return this.moving;
    }
    /* the pages by name; the lit piece slides along with the pages */
    bar(p, th, s, bw) {
        const { x, y, w, h } = BAR, at = clamp(s.shown, 0, NAMES.length - 1), n = NAMES.length;
        if (th.full) p.rect(0, y + h - 2, W, H - y - h + 2, fade(th.bg, .94));
        if (!th.pix) p.face(x, y, w, h, 16, fade(th.bg, .8)); p.panel(x, y, w, h, { c: 16 }); p.panel(x + at * bw + 6, y + 7, bw - 12, h - 14, { on: 1, c: 12 });
        for (let i = 0; i < n; i++) {
            const near = Math.max(0, 1 - Math.abs(i - at)), c = th.pix ? th.ink : mix(th.dim, '#ffffff', near), cx = x + (i + .5) * bw, ic = th.pix ? 0 : 40, tw = this.wide(WORDS[i]), x0 = cx - (tw + ic) / 2;
            if (i && !th.pix && near < .05 && Math.abs(i - 1 - at) > .95) p.line([[x + i * bw, y + 22], [x + i * bw, y + h - 22]], fade(th.edge, .45), 1.5);
            if (ic) this.icon(i, x0 + 14, y + h / 2, c); p.tx(WORDS[i], x0 + ic, y + h / 2 + (th.pix ? 9 : 10), th.pix ? 27 : 30, c, 'left', 700);
        }
    }
    wide(w) { const { p, th } = this; if (!this.words) this.words = {}; const k = (th.pix ? 'p' : 's') + w; return this.words[k] || (this.words[k] = p.width(w, th.pix ? 27 : 30)); }
    icon(i, x, y, c) {
        const { p } = this, L = (...v) => p.line(v.map((q) => [x + q[0], y + q[1]]), c, 2.6);
        switch (i) {
        case 0: L([-13, 0], [0, -12], [13, 0]); L([-9, -2], [-9, 11], [9, 11], [9, -2]); break;
        case 1: p.ring(x - 6, y + 1, 8, 2.6, c, 0, 360); p.ring(x + 9, y + 1, 5.5, 2.6, c, 0, 360); break;
        case 2: L([-12, 11], [-12, -11]); L([-12, 11], [13, 11]); L([-9, 6], [-2, 2], [4, -5], [12, -9]); break;
        case 3: L([0, -8], [0, 8]); [[-11, -8], [11, -8], [-11, 8], [11, 8]].forEach((q) => L([q[0], q[1] - 4.5], [q[0], q[1] + 4.5])); L([-10, -8], [10, -8]); L([-10, 8], [10, 8]); break;
        case 4: L([-13, 1], [-7, 1], [-3, -10], [3, 10], [7, 1], [13, 1]); break;
        case 5: L([-9, -11], [9, -11], [9, 1], [-9, 1], [-9, -11]); L([0, 1], [0, 12]); L([-9, -6], [9, -6]); break;
        case 6: p.ring(x, y + 2, 11, 2.6, c, 0, 360); L([0, -13], [0, -9]); L([0, 2], [5, -4]); break;
        default: L([-13, -8], [13, -8]); L([-13, 1], [13, 1]); L([-13, 10], [13, 10]); p.circle(x - 5, y - 8, 4, c); p.circle(x + 6, y + 1, 4, c); p.circle(x - 2, y + 10, 4, c);
        }
    }
    /* what drifts behind the pages: smoke and embers over the ruins, light running along Anya's rails */
    air(p, th, s) {
        if (!th.full) return;
        const n = s.motion ? Math.floor(s.now / 33) * 33 : 0;
        if (th.war) {
            const g = this.art.get('smk', th, true);
            for (let i = 0; i < 3; i++) { const w = 1500 + i * 260, x = (n * (.012 + i * .006) + i * 900) % (W + w) - w; p.alpha([.46, .34, .42][i]); p.picture(g, x, [60, 250, 400][i], w, w * .27); } p.alpha(1);
            if (s.motion) for (let i = 0; i < 26; i++) { const z = (i * 137.5) % 97 / 97, q = (n * .00006 * (1 + z) + i * .618) % 1, x = ((i * 211) % W + Math.sin(n * .0007 + i) * 50 + q * 160) % W, y = H - q * 640; p.line([[x, y], [x + 5 + z * 9, y - 3 - z * 6]], fade(z > .5 ? '#ffb04a' : '#ff6a1c', Math.sin(q * Math.PI) * .85), 2 + z * 2.6); }
        } else {
            const q = (n * .00016) % 1, u = q * 1.5 - .25;
            if (s.motion) { p.glow(W * u, 26, 210, 34, '#ffc4ea', .75 * Math.sin(q * Math.PI)); p.glow(W * (1 - u), 612, 260, 30, th.acc, .5 * Math.sin(q * Math.PI)); }
            for (let i = 0; s.motion && i < 14; i++) { const z = (i * 137.5) % 97 / 97, r = (n * .00005 * (1 + z) + i * .618) % 1; p.circle((i * 263 + Math.sin(n * .0006 + i) * 40) % W, H - r * H, 1.6 + z * 2.6, fade('#ff9ad8', Math.sin(r * Math.PI) * .6)); }
        }
    }
    /* what moves on its own */
    _step(s) {
        const v = s.v, dt = s.dt, k = (r) => 1 - Math.exp(-dt * r), to = v.flap.on ? FL[v.flap.eff] ? FL[v.flap.eff][2] : 2.4 : 2.4;
        if (this.flapPos === null) this.flapPos = to;
        if (Math.abs(to - this.flapPos) > .01) { this.flapPos += (to - this.flapPos) * k(6); this.moving = true; } else this.flapPos = to;
        for (const g of ['dr_front', 'dr_rear']) { const w = g === 'dr_front' && v.xd.mode === 'RWD' ? 0 : 1, a = this.glow[g] === undefined ? w : this.glow[g]; this.glow[g] = Math.abs(w - a) < .01 ? w : a + (w - a) * k(5); if (this.glow[g] !== w) this.moving = true; }
        if (v.running && s.motion && (s.page === 2 || s.page === 5)) { this.crank += dt * (5 + v.rpm / 420); this.turn += dt * (6 + v.rpm * .0085); }
    }
    /* the page lies over the bar: its left part smaller towards the left, its panel towards the right, who stands between them in full */
    fit(on) { const f = on ? this.th.full ? FIT : LEFT : RIGHT; this.p.at(f.k, f.x, f.y + this.off); }
    whole() { this.p.at(1, 0, this.off); }

    /* ---------- pieces ---------- */
    /* a render at x, y, w wide, with its reflection's light on the floor; returns its height */
    part(name, x, y, w, a) {
        const g = this.art.get(name, this.th), base = this.art.index[name], h = w * base[3] / base[8] / (base[2] / base[7]);
        if (!g) { this.moving = true; return h; }
        if (a !== undefined) this.p.alpha(a);
        this.p.picture(g, x + g.ax * w, y + g.ay * h, g.aw * w, g.ah * h);
        if (a !== undefined) this.p.alpha(1);
        return h;
    }
    floor(x, y, rx) { this.p.glow(x, y, rx, rx * .2, this.th.acc, .42); }
    spot(k, set, x, y, w, h) { const a = (this.art.anchors[set] || {})[k] || [.5, .5]; return [x + a[0] * w, y + a[1] * h]; }
    title(a, b, c, max) {
        const { p, th } = this;
        p.line([[62, 52], [50, 63], [62, 74]], th.acc, 4); p.hit(40, 14, 560, 136, 'back', () => this.go(0));
        p.tx(a, 82, 74, 32, th.dim, 'left', 500); p.tx(b, 68, 138, 66, c || th.ink, 'left', 700, max || 640);
    }
    /* a line from the part to its reading */
    call(q, lx, ly, name, value, unit, o) {
        o = o || {};
        const { p, th } = this, wd = o.w || 210, c = th.acc, e0 = o.right ? lx : lx - wd, e1 = o.right ? lx + wd : lx, near = q[0] > (e0 + e1) / 2;
        p.line([q, [near ? e1 + 14 : e0 - 14, ly - 10], [near ? e0 : e1, ly - 10]], th.pix ? th.ink : fade(c, .8), 2);
        if (!th.pix) p.circle(q[0], q[1], 15, fade(c, .2)); p.circle(q[0], q[1], 7, '#000000a0'); p.circle(q[0], q[1], 6, c);
        const al = o.right ? 'left' : 'right';
        p.tx(name, lx, ly - 24, 28, th.dim, al, 500); p.val(value, unit || '', lx, ly + 34, o.z || 42, al);
        if (o.tap) p.hit(e0, ly - 64, wd, 116, 'call:' + name, o.tap);
    }
    /* the right side: who stands there, and the panel; returns the panel's top */
    side(i) {
        const { p, th, PX, PW } = this;
        if (th.full) {
            this.whole(); const g = this.art.get(th.full + i, th), x = 1226, k = th.war ? .9 : 1, foot = 634;
            p.glow(x, foot - 380, 430, 430, th.war ? '#ff7a30' : th.acc, th.war ? .26 : .34); p.glow(x, foot - 6, 230, 34, '#000000', .9);
            if (g) { const gx = Math.max(1002, Math.min(1446 - g.w * k, x - g.w * k / 2)); if (!th.war && i === 4) this.seat(gx + 34, foot - 206, 196); p.picture(g, gx, foot - g.h * k, g.w * k, g.h * k); } else this.moving = true;           // (the unit starts right of the page's values)
            this.haze(x, foot); this.fit(false); p.panel(PX, 40, PW, 650); return 40;
        }
        this.fit(false); p.panel(PX, 60, PW, 630); return 60;
    }
    /* what she sits on: a block of the hall's glass */
    seat(x, y, w) { const { p, th } = this; p.panel(x, y, w, 634 - y, { c: 18 }); p.line([[x + 20, y + 2], [x + w - 20, y + 2]], th.acc, 4); }
    /* smoke along the ground, in front of the unit's feet */
    haze(x, y) { const { p, th, s } = this; if (!th.war) return; const g = this.art.get('smk', th, true), t = s.motion ? Math.sin(s.now * .0002) * 60 : 0; p.alpha(.62); p.picture(g, x - 430 + t, y - 120, 860, 190); p.alpha(1); }
    rows(y, n, top, foot) { const a = y + top, h = (690 - (foot || 22) - a) / n; return (k) => [a + k * h, h]; }
    /* a row to choose from: the chosen one lies raised and lit */
    row(x, y, w, h, on, a, b, key, tap) {
        const { p, th } = this, big = h > 84, ink = th.pix ? th.ink : on ? '#ffffff' : th.ink, dim = on && !th.pix ? '#ffffffd8' : th.dim;
        if (on) p.panel(x, y + 5, w, h - 10, { on: 1, c: 14 }); else if (!th.pix) p.line([[x + 14, y + h], [x + w - 14, y + h]], fade(th.edge, .33), 1.5);
        const two = b && big; p.tx(a, x + 28, y + h / 2 + (two ? -2 : 12), big ? 38 : 34, ink, 'left', 700, w - 50);
        if (b) { if (two) p.tx(b, x + 28, y + h / 2 + 32, 27, dim, 'left', 500, w - 50); else p.tx(b, x + w - 24, y + h / 2 + 10, 27, dim, 'right', 500, w * .55); }
        p.hit(x, y, w, h, key, tap);
    }
    /* a line of state: a dot (busy: a turning ring) and words */
    state(busy, bad, x, y, s, max) { const { p, th } = this; if (busy) { this.moving = true; const a = this.s.now * .7 % 360; p.ring(x + 10, y - 9, 11, 4, th.acc, a, a + 230); } else p.circle(x + 10, y - 9, 7, th.pix ? th.ink : bad ? th.hot : GREEN); p.tx(s, x + 36, y, 28, bad ? th.hot : th.dim, 'left', 500, max || this.PW - 90); }
    tick(x, y, ok) { const { p, th } = this; if (ok) p.line([[x, y - 11], [x + 8, y - 3], [x + 23, y - 21]], th.pix ? th.ink : GREEN, 4); else p.line([[x + 2, y - 10], [x + 20, y - 10]], ok === null ? th.dim : th.hot, 4); }
    sep(y) { this.p.line([[this.PX + 30, y], [this.PX + this.PW - 30, y]], fade(this.th.edge, .33), 1.5); }
    toggle(x, y, on) { const { p, th } = this; p.round(x, y, 86, 44, th.pix ? 0 : 22, on ? (th.pix ? '#5b8a1c' : th.ac2) : th.off); if (th.pix) p.rect(on ? x + 46 : x + 4, y + 4, 36, 36, th.ink); else p.circle(on ? x + 64 : x + 22, y + 22, 17, '#ffffff'); }
    /* a control that is off in Settings: says so, and opens them */
    shut(y0, what, why) {
        const { p, th, PX, PW } = this, x = PX + PW / 2, y = y0 + (690 - y0) / 2;
        p.circle(x, y - 92, 34, fade(th.off, .9)); p.ring(x, y - 92, 17, 5, th.dim, 30, 330); p.line([[x, y - 114], [x, y - 94]], th.dim, 5);
        p.tx(what, x, y - 12, 40, th.ink, 'center', 700, PW - 60); why.forEach((s, i) => p.tx(s, x, y + 32 + i * 36, 28, th.dim, 'center', 500, PW - 50));
        p.panel(PX + 40, y + 66 + why.length * 18, PW - 80, 74, { on: 1, c: 14 }); p.tx('Open Settings', x, y + 115 + why.length * 18, 34, th.pix ? th.ink : '#ffffff', 'center'); p.hit(PX + 40, y + 66 + why.length * 18, PW - 80, 74, 'settings', () => this.go(7));
    }
    trace(x, y, w, h, list, lo, hi, o) {
        const { p, th } = this; o = o || {};
        if (o.grid) for (let i = 0; i <= o.grid; i++) { const q = y + h - h * i / o.grid; p.line([[x, q], [x + w, q]], fade(th.edge, .33), 1.5); p.tx((i / o.grid * (hi - lo) + lo).toFixed(1), x - 14, q + 9, 26, th.dim, 'right', 500); }
        for (const [k, c, fill, lw] of list) {
            const v = this.s.hist[k] || []; let run = [];
            const out = () => { if (run.length > 1) { if (fill) p.under(run, y + h, th.pix ? '#8ebb12' : fade(c, .5), th.pix ? '#8ebb12' : fade(c, .02), y); p.line(run, c, lw || 4); } run = []; };
            for (let i = 0; i < v.length; i += 1) { if (v[i] === null) { out(); continue; } run.push([x + w - (v.length - 1 - i) * w / 179, y + h - clamp((v[i] - lo) / (hi - lo)) * h]); }
            const e = run[run.length - 1]; out(); if (e) p.circle(e[0], e[1], 6, c);
        }
    }

    /* ---------- the car: every part opens its page ---------- */
    car(p, th, v) {
        this.fit(false);
        const tot = v.mis ? v.mis.reduce((a, b) => a + (b || 0), 0) : null, warm = v.oil !== null && v.oil >= 118, t = v.tune, X = { AWD: 'AWD', RWD: 'RWD', REQUESTED: 'RWD asked' }[v.xd.mode] || (v.xd.seen ? 'AWD' : '--');
        // who stands there: half of the screen's height and more; without a character the car itself
        if (th.home) {
            this.whole();
            const g = this.art.get(th.home, th), x = 1470;
            if (th.coast) this.coast(p, th, v, g); else if (!th.war) this.anya(p, th, v, g, 1082); else {
            p.glow(x, 330, 560, 460, th.war ? '#ff7a30' : th.acc, th.war ? .34 : .42); if (g) p.picture(g, x - 560, H + 2 - g.h, g.w, g.h); else this.moving = true; this.haze(x, 660); this.haze(x + 260, 650); }
            this.fit(true); if (th.full) p.at(LEFT.k, LEFT.x, LEFT.y + this.off);
        } else {
            const w = 800, x = 1120, y = 130; this.floor(x + 420, y + 356, 420); const h = this.part('dr', x, y, w); this.lit(x, y, w, h);
            const r = v.split === null ? null : Math.round(v.split), bx = 1230, bw = 610; p.tx('Front', bx, 612, 28, th.dim, 'left', 500); p.tx('Rear', bx + bw, 612, 28, th.dim, 'right', 500); p.num(r === null ? '--' : 100 - r + '%', bx + 92, 614, 38); p.num(r === null ? '--' : r + '%', bx + bw - 80, 614, 38, th.ink, 'right');
            p.rect(bx, 636, bw, 12, th.off); if (r !== null) { p.rect(bx, 636, bw * (100 - r) / 100, 12, th.pix ? '#5b8a1c' : th.ac2); p.rect(bx + bw * (100 - r) / 100 + 4, 636, Math.max(0, bw * r / 100 - 4), 12, th.acc); } p.hit(1180, 130, 720, 540, 'to:car', () => this.go(3));
        }
        p.at(LEFT.k, LEFT.x, LEFT.y + this.off); p.picture(this.art.get('logo', th, true), 62, 26, 212, 44); p.tx('Engine', 288, 64, 42);
        const say = tot ? 'Misfire found' : warm ? 'Oil is hot' : v.oil === null ? (v.awake ? 'Waiting for the car' : 'Ignition is off') : v.oil < 75 ? 'Warming up' : 'Ready'; p.circle(1106, 52, 8, tot || warm ? th.hot : th.pix ? th.ink : v.oil === null ? th.dim : GREEN); p.tx(say, 1086, 63, 34, tot || warm ? th.hot : th.dim, 'right', 500);
        this.scale(62, 96, 664, 196, 'Engine speed', v.rpm === null ? null : thou(Math.round(v.rpm)), 'rpm', v.rpm, 0, 8000, 16, 14, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
        this.scale(62, 304, 664, 196, 'Boost', f0(v.boost, 2), 'bar', v.boost, 0, 2.5, 20, 17, ['0.0', '0.5', '1.0', '1.5', '2.0', '2.5']);
        p.panel(740, 96, 380, 196, { c: 20 }); p.tx('Speed', 768, 138, 30, th.dim, 'left', 500); p.tx('km/h', 1092, 138, 28, th.dim, 'right', 500); p.val(v.speed === null ? null : f0(Math.max(0, v.speed)), '', 766, 252, th.num === 'mich' ? 86 : 100); p.num(v.gearText || '--', 1092, 252, th.num === 'mich' ? 62 : 84, th.acc, 'right', 130);
        p.panel(740, 304, 380, 196, { c: 20 });
        [['Power', v.kw, 'kW', v.peak && v.peak.kw, 400], ['Torque', v.torque === null ? null : Math.max(0, v.torque), 'Nm', v.peak && v.peak.nm, 800]].forEach(([a, q, u, pk, hi], i) => {
            const y = 350 + i * 88; p.tx(a, 768, y, 30, th.dim, 'left', 500); if (pk) p.tx((th.pix ? 'Max ' : 'Peak ') + f0(pk), th.pix ? 876 : 862, y, 26, th.pix ? th.ink : th.hot, 'left', 500); p.val(f0(q), u, 1092, y + 2, 38, 'right');
            const top = pk > hi ? Math.ceil(pk / 100) * 100 : hi, w = 324; p.rect(768, y + 20, w, 12, th.off); if (q !== null) p.rect(768, y + 20, w * clamp(q / top), 12, th.acc); if (pk) p.rect(768 + w * clamp(pk / top) - 2, y + 15, 4, 22, th.pix ? th.ink : th.hot);
        });
        // the rest of the app in five words; a tap goes there
        const tiles = [['Exhaust', v.flap.on ? (FL[v.flap.sel] || FL.OEM)[0] : 'Off', 1], ['Map', !t.on ? 'Off' : (t.kind === 'bm3' ? 'BM3 ' : 'MHD ') + (t.map || ''), 2], ['xDrive', X, 3], ['Oil', v.oil === null ? '--' : f0(this.deg(v.oil)) + '°', 4, warm], ['Cylinders', tot === null ? '--' : tot ? tot + ' misfires' : 'Clean', 5, tot]], w = 202, gap = 12;
        tiles.forEach(([a, b, g, bad], i) => { const x = 62 + i * (w + gap); p.panel(x, 512, w, 178, { c: 18 }); p.tx(a, x + 22, 556, 30, th.dim, 'left', 500); p.tx(b, x + 22, 622, 46, bad ? th.hot : th.ink, 'left', 700, w - 40); p.rect(x + 22, 652, w - 44, 6, bad ? th.hot : b === 'Off' || b === '--' ? th.off : th.acc); p.hit(x, 512, w, 178, 'to:' + g, () => this.go(g)); });
    }
    /* Anya on Home. parked and driving she breathes, sways a little, her flag waves and the light behind her follows the revs (Motion in Settings off: a still picture) */
    anya(p, th, v, g, x) {
        const s = this.s, n = s.now / 1000, P = !!s.motion, ease = (a, b, r) => (Math.abs(b - a) < .004 ? b : a + (b - a) * (1 - Math.exp(-s.dt * r)));
        this.alive = ease(this.alive || 0, P ? 1 : 0, 5); this.come = P || this.come ? ease(this.come || 0, 1, 4) : 1; if (P || this.alive) this.moving = true;
        const L = this.alive, rev = clamp((v.rpm || 0) / 7000), W0 = 734, H0 = 716, k = 1 + L * .007 * Math.sin(n * 1.75), dx = x + L * 2.4 * Math.sin(n * .8) + (1 - this.come) * 90, dy = H + 2 - H0 * k;
        p.glow(x + 390, 330, 560, 460, th.acc, .36 + L * (.06 * Math.sin(n * 1.75) + .42 * rev)); if (L * rev > .02) p.glow(x + 330, 250, 330, 330, '#ffd2ee', L * rev * .5);
        if (!g) { this.moving = true; return; }
        p.alpha(this.come); p.picture(g, dx + g.ax * W0, dy + g.ay * H0 * k, g.w, g.h * k);
        for (let i = 0; i < 10; i++) { const f = this.art.get('af' + i, th, true), far = (i + 1) / 10; if (f) p.picture(f, dx + f.ax * W0, dy + f.ay * H0 * k + L * far * 3.4 * Math.sin(n * 4.2 - i * .2), f.w, f.h * k); }
        p.alpha(1);
    }
    /* NEON COAST's Home: the car on its road (the ground's lines meet at 1470, 400). Palms and lane marks come with the car's speed, lights and flames with the revs; Motion in Settings off: it stands */
    coast(p, th, v, g) {
        const s = this.s, on = !!s.motion, n = on ? s.now / 1000 : 0, kmh = on ? Math.max(0, v.speed || 0) : 0, rev = clamp((v.rpm || 0) / 7000), X = 1470, Y = 400, F = 1625;
        this.pace = (this.pace || 0) + (kmh - (this.pace || 0)) * (1 - Math.exp(-s.dt * 4)); if (!on) this.pace = 0; this.way = ((this.way || 0) + this.pace * .153 * s.dt) % 3600; if (on) this.moving = true;
        for (let i = 0; i < 9; i++) for (const q of [-1, 1]) {
            const a = i * 8 - this.way * 1.8 % 8 + 7.6, b = a + 3.1; if (a < 7.3) continue;
            const w = 24 / a, W1 = 24 / b, x0 = X + q * 2080 / a, x1 = X + q * 2080 / b, y0 = Y + F / a, y1 = Y + F / b; for (let k = -1; k <= 1; k++) p.line([[x0 + k * w * 2, y0], [x1 + k * W1 * 2, y1]], fade('#ffe0f4', .8 * clamp(1.2 - a / 60)), Math.max(1.5, w * 2.2));
        }
        const palm = [this.art.get('nc_palm0', th), this.art.get('nc_palm1', th)], o = this.way + 6;
        for (let i = 7; i >= 0; i--) for (const q of [-1, 1]) {
            const z = i * 15 - o % 15 + 13 + (q > 0 ? 4 : 0), h = 7670 / z, w = h * .7826, x = X + q * (8320 / z + 28) + h * .006 * Math.sin(n * 1.1 + i * 2), t = palm[(i + Math.floor(o / 15)) % 2]; if (z < 8 || x - w * .35 < 1010 || x - w / 2 > W || !t) continue;
            p.alpha(clamp((118 - z) / 40)); p.picture(t, x - w / 2, Y + F / z - h, w, h);
        }
        p.alpha(1); if (!g) { this.moving = true; return; }
        const bob = kmh > 5 ? Math.sin(n * 23) * Math.min(1.4, kmh / 110) : rev > .2 ? Math.sin(n * 60) * rev : 0, w = 700, h = w * g.h / g.w, x = X - w / 2 + (on ? 7 * Math.sin(n * .6) * Math.min(1, this.pace / 60) : 0), y = 630 - h + bob;
        p.glow(X, 624, 400, 34, '#000000', 1); p.picture(g, x, y, w, h);
        for (const q of [-1, 1]) { p.glow(X + (x - X + w / 2) + q * 228, y + h * .435, 150, 62, '#ff1e48', .38 + .5 * rev); if (rev > .9) for (const u of [189, 130]) p.glow(X + (x - X + w / 2) + q * u, y + h * .845, 46, 40, '#8fa4ff', (rev - .9) * 9 * (.7 + .3 * Math.sin(n * 71 + u))); }
    }
    /* a scale of slanted blocks: lit up to the value, the last ones red */
    scale(x, y, w, h, name, val, unit, v, lo, hi, n, red, marks) {
        const { p, th } = this, bx = x + 28, bw = w - 56, by = y + 76, bh = h - 126, s = th.pix || th.cut === 'round' ? 0 : 14, gap = 4, q = v === null ? 0 : clamp((v - lo) / (hi - lo)), cell = (bw - s) / n;
        p.panel(x, y, w, h, { c: 20 }); p.tx(name, bx, y + 42, 30, th.dim, 'left', 500); p.val(val, unit, x + w - 28, y + 54, 56, 'right');
        const V = [], at = (a, b, c0, c1) => { const y1 = by + bh; V.push([a + s, by, c0], [b + s, by, c0], [b, y1, c1], [a + s, by, c0], [b, y1, c1], [a, y1, c1]); };
        for (let i = 0; i < n; i++) {
            const a = bx + i * cell, b = a + cell - gap, hot = i >= red, f = clamp(q * n - i), lit = hot ? th.hot : mix(th.ac2, th.acc, i / red);
            if (f < 1) at(a, b, hot && !th.pix ? fade(th.hot, .34) : fade(th.off, th.pix ? 1 : .8), hot && !th.pix ? fade(th.hot, .22) : fade(th.off, th.pix ? 1 : .5));
            if (f > 0) at(a, a + (b - a) * f, th.pix ? th.ink : mix(lit, '#ffffff', .28), lit);
        }
        p.tris(V); if (q > 0) { const e = bx + bw * q - s * q; p.line([[e + s, by - 6], [e, by + bh + 6]], th.ink, 4); }
        marks.forEach((m, i) => { const mx = bx + (bw - s) * i / (marks.length - 1); p.tx(m, clamp(mx, bx, bx + bw), y + h - 18, 26, i / (marks.length - 1) >= red / n && !th.pix ? th.hot : th.dim, i === 0 ? 'left' : i === marks.length - 1 ? 'right' : 'center', 500); });
    }
    lit(x, y, w, h) { for (const n of ['dr_front', 'dr_rear']) { const a = this.glow[n]; if (a < .02) continue; const g = this.art.get(n, this.th); if (!g) { this.moving = true; continue; } this.p.alpha(a); this.p.picture(g, x + g.ax * w, y + g.ay * h, g.aw * w, g.ah * h); this.p.alpha(1); } }
    deg(c) { return c === null || c === undefined ? null : this.set('temp') === 'f' ? c * 1.8 + 32 : c; }

    /* ---------- the exhaust flap ---------- */
    exhaust(p, th, v, now) {
        const x = 96, y = 22, w = 1060, F = v.flap, { PX, PW } = this, f = clamp(this.flapPos, 0, 6), a = Math.floor(f), b = Math.min(6, a + 1);
        this.floor(640, 560, 560);
        // the frame nearest that is already read, until the right one is
        let k = 'ex' + a; if (!this.art.has(k, th)) { this.art.get(k, th); if (!this.art.has(k, th)) { this.moving = true; for (let d = 1; d < 7; d++) { const q = [a - d, a + d].find((i) => i >= 0 && i < 7 && this.art.has('ex' + i, th)); if (q !== undefined) { k = 'ex' + q; break; } } } }
        const h = this.part(k, x, y, w); if (f - a > .02 && k === 'ex' + a) this.part('ex' + b, x, y, w, f - a);
        const A = (q) => this.spot(q, 'exhaust', x, y, w, h), eff = FL[F.eff] || FL.OEM, limit = F.limit || null;
        if (this.s.motion && v.running && !th.pix && f > 1) { const q0 = Math.floor(now / 33) * 33; for (let i = 0; i < 14; i++) { const z = (i * 73 % 17) / 17, q = (q0 / 1500 * (.8 + z * .4) + i / 14) % 1, s = A(i & 1 ? 'flapL' : 'flapR'), R = 60 + q * 170; p.glow(s[0] - q * 210 * (.6 + z * .6), s[1] + 30 + q * 110 * (.6 + z * .6), R, R, '#e6ecf2', (1 - q) * Math.min(1, q * 6) * .10 * Math.min(1, v.rpm / 3000 + .3)); } }
        this.title('Exhaust flap', !F.on ? 'The car decides' : F.busy ? 'Switching' : F.taken ? 'The car has it' : F.sel === 'DRIVE' ? 'Drive mode, ' + eff[0].toLowerCase() : eff[0]);
        this.call(A('flapR'), 1180, 420, 'Flap', !F.on || F.eff === 'OEM' ? 'Car' : F.eff === 'OPEN' ? 'Open' : 'Closed', '', { w: 150 }); this.call(A('act'), 1180, 110, 'Engine unit', F.on ? (F.found ? 'Found' : 'Not found') : 'Not asked', '', { w: 190 });
        // engine speed, and where a closed flap goes back to the car
        const sx = 70, sw = 700, sy = 640, lim = F.on && limit ? limit : null;
        p.tx(!F.on ? 'Engine speed' : lim ? 'Closed only below ' + thou(lim) + ' rpm' : F.mhd ? 'MHD keeps the flap where you set it' : 'No engine speed limit', sx, sy - 34, 28, th.dim, 'left', 500);
        p.rect(sx, sy, sw, 12, th.off); if (lim) p.rect(sx + sw * lim / 7000, sy, sw * (1 - lim / 7000), 12, th.pix ? '#5b8a1c' : fade(th.hot, .44));
        if (v.rpm !== null) { const m = sw * clamp(v.rpm / 7000); p.rect(sx, sy, m, 12, th.acc); p.rect(sx + m - 3, sy - 10, 6, 32, th.ink); }
        if (lim) p.rect(sx + sw * lim / 7000 - 1, sy - 6, 3, 24, th.ink); p.val(v.rpm === null ? null : thou(Math.round(v.rpm / 10) * 10), 'rpm', sx + sw + 34, sy + 20, 42);
        if (F.on && F.next !== null) p.tx('Sent again in ' + F.next + ' s', 1180, 560, 28, th.dim, 'right', 500);
        const y0 = this.side(1), top = 130;
        if (!F.on) { this.shut(y0, 'Flap control is off', ['The car works its own flap', 'until you turn this on']); return; }
        const at = this.rows(y0, 4, top); p.tx('Flap position', PX + 40, y0 + 62, 38);
        const bad = F.err || F.lostRpm || !F.fits || !F.found;
        this.state(F.busy, !F.busy && bad, PX + 34, y0 + 104, F.busy ? 'Sending to the engine unit' : !F.found ? 'Engine unit not found, ignition on?' : !F.fits ? 'This engine unit has no known flap' : F.lostRpm ? 'Engine speed lost, press Closed again' : F.err ? 'Not accepted by the engine unit' : F.taken ? 'Closes again below ' + thou((limit || 4000) - 500) + ' rpm' : F.sel === 'DRIVE' && !F.drive ? 'Waiting for the driving mode' : F.mhd ? 'Kept by MHD' : F.ok ? 'Accepted by the engine unit' : 'Ready');
        ['OPEN', 'CLOSED', 'OEM', 'DRIVE'].forEach((q, i) => { const [ry, rh] = at(i); this.row(PX + 16, ry, PW - 32, rh, F.sel === q, FL[q][0], FL[q][1], 'flap:' + q, () => this.act.flap(q)); });
    }

    /* ---------- the engine map ---------- */
    map(p, th, v) {
        const t = v.tune, bm = t.kind === 'bm3', { PX, PW } = this, x = 20, y = 160, w = 600;
        this.floor(330, 570, 330); let k = Math.floor(this.turn) % 6; for (let d = 0; d < 6 && !this.art.has('tu' + k, th); d++) k = (k + 5) % 6; for (let i = 0; i < 6; i++) if (!this.art.has('tu' + i, th)) { this.art.get('tu' + i, th); this.moving = true; break; } this.part('tu' + k, x, y, w);
        this.title('Engine map', !t.on ? 'No tune picked' : t.busy ? 'One moment' : t.map ? 'Map ' + t.map + (t.sure ? ' active' : ' sent') : 'Map not read');
        const cx = 650;
        [['Diagnostic link', v.link ? 'Connected' : 'Not there', v.link], ['Tuning software', t.on ? (bm ? 'Bootmod3' : 'MHD') : 'None picked', t.on ? true : null], [bm ? 'ROM' : 'Map', bm ? t.rom ? String(t.rom) + ', known' : 'Not recognised' : t.on ? t.sure ? 'Read back' : t.map ? 'Accepted' : 'Not read' : '--', !t.on ? null : bm ? !!t.rom : t.map ? true : null]].forEach(([a, b, ok], i) => { const q = 62 + i * 48; this.tick(cx, q, ok); p.tx(a, cx + 42, q, 30, th.dim, 'left', 500); p.tx(b, 1190, q, 30, th.ink, 'right', 700, 300); });
        p.panel(642, 200, 566, 372, { c: 22 }); this.trace(712, 278, 464, 250, [['boost', th.acc, true, 5], ['target', th.pix ? '#24500f' : '#ffffffc0', false, 3]], 0, 2, { grid: 4 });
        p.tx('Boost', 668, 244, 30, th.dim, 'left', 500); p.val(f0(v.boost, 2), 'bar', 1184, 248, 46, 'right');
        [['Target', f0(v.target, 2), 'bar'], ['Ignition', f0(v.ign, 1), '°'], ['Rail', f0(v.hp), 'bar'], ['Load', f0(v.load), '%']].forEach(([a, b, c], i) => { const q = 660 + i * 142; p.tx(a, q, 618, 27, th.dim, 'left', 500); p.val(b, c, q, 664, 38); });
        const y0 = this.side(2), hw = (PW - 48) / 2, ty = y0 + 18, big = true;
        ['bm3', 'mhd'].forEach((q, i) => { const on = t.on && t.kind === q, bx = PX + 18 + i * (hw + 12), asked = this.ask === 'tuner:' + q; if (on || asked) p.panel(bx, ty, hw, 62, { on: 1, c: 12 }); else { p.face(bx, ty, hw, 62, 12, th.pix ? '#b4e22c' : '#ffffff0c'); } p.tx(asked ? 'Tap again' : q === 'bm3' ? 'Bootmod3' : 'MHD', bx + hw / 2, ty + 43, 36, on || asked ? (th.pix ? th.ink : '#ffffff') : th.dim, 'center'); p.hit(bx, ty, hw, 62, 'tuner:' + q, () => { if (!on) this.act.tuner(q); }); });
        const my = ty + 74;
        if (!t.on) { const lines = this.ask && /^tuner/.test(this.ask) ? ['Maps can be changed from here then.', 'Only pick the tune that is flashed.', 'Tap it again to go on.'] : ['Pick the software this car', 'is tuned with. Until then', 'no map is changed.']; lines.forEach((s, i) => p.tx(s, PX + PW / 2, my + (690 - my) / 2 - 20 + i * 42, 32, i === 2 ? th.ink : th.dim, 'center', 500, PW - 50)); return; }
        const note = t.busy || (t.bad && t.note), ex = 70 + (note ? 40 : 0), mh = (690 - 18 - ex - my) / (big ? 4 : 2);
        for (let n = 1; n <= 4; n++) {
            const i = n - 1, on = t.map === n, m = t.maps && t.maps[i], a = bm ? 'Slot ' + n : m ? m.fuel : 'Map ' + n, b = bm ? 'Bootmod3 map' : m ? m.power + ' % power' : t.name || 'MHD map', hi = on && !th.pix;
            if (big) { const ry = my + i * mh; this.row(PX + 16, ry, PW - 32, mh, on, '', '', 'map:' + n, () => this.act.map(n)); p.num(n, PX + 48, ry + mh / 2 + 20, 60, hi ? '#ffffff' : th.ink); p.tx(a, PX + 120, ry + mh / 2 - 2, 34, hi ? '#ffffff' : th.ink, 'left', 700, PW - 150); p.tx(b, PX + 120, ry + mh / 2 + 32, 27, hi ? '#ffffffd0' : th.dim, 'left', 500, PW - 150); }
            else { const bx = PX + 18 + (i % 2) * (hw + 12), by = my + (i >> 1) * mh; if (on) p.panel(bx, by, hw, mh - 10, { on: 1, c: 14 }); else p.face(bx, by, hw, mh - 10, 14, '#ffffff0a'); p.num(n, bx + 24, by + mh / 2 + 16, 60, hi ? '#ffffff' : th.ink); p.tx(a, bx + 82, by + mh / 2 - 8, 27, hi ? '#ffffff' : th.ink, 'left', 700, hw - 94); p.tx(b, bx + 82, by + mh / 2 + 24, 26, hi ? '#ffffffd8' : th.dim, 'left', 500, hw - 94); p.hit(bx, by, hw, mh, 'map:' + n, () => this.act.map(n)); }
        }
        if (note) this.state(t.busy, t.bad && !t.busy, PX + 28, 690 - 74, t.busy ? 'Talking to the engine unit' : this.plain(t.note));
        const by = 690 - 32;
        if (bm) {
            const at = this.slide === null ? t.burble : this.slide, q = PX + 178, qw = PW - 366; p.tx('Burbles', PX + 32, by, 32); p.rect(q, by - 16, qw, 10, th.off); p.rect(q, by - 16, qw * (at || 0) / 12, 10, th.acc); p.circle(q + qw * (at || 0) / 12, by - 11, 15, th.ink); p.num(at === null ? '--' : at.toFixed(1), PX + PW - 34, by + 1, 38, th.ink, 'right');
            const step = (d) => { this.slide = clamp((this.slide === null ? t.burble || 0 : this.slide) + d * .5, 0, 12); this.act.burbles(this.slide); };
            p.hit(PX + 20, by - 50, PW / 2 - 20, 76, 'burble:-', () => step(-1), step); p.hit(PX + PW / 2, by - 50, PW / 2 - 20, 76, 'burble:+', () => step(1), step);
        } else { p.tx('Max cooling', PX + 32, by, 32); this.toggle(PX + PW - 120, by - 34, t.cool); if (!v.running && PW > 500 && !th.pix) p.tx('Start the engine first', PX + PW - 144, by, 27, th.dim, 'right', 500); p.hit(PX, by - 48, PW, 76, 'cooling', () => this.act.cooling()); }
    }
    /* idrive7-apps' notes in this app's letters */
    plain(s) { return String(s || '').replace(/\s*·\s*/g, ', ').replace(/…/g, '').replace(/\bthe DME\b/g, 'the engine unit').replace(/\bDME\b/g, 'engine unit').replace(/[^\x20-\x7e°]/g, ''); }

    /* ---------- xDrive ---------- */
    xdrive(p, th, v, now) {
        const x = 10, y = 74, w = 1170, D = v.xd, { PX, PW } = this, M = { AWD: 'All-wheel drive', RWD: 'Rear-wheel drive', REQUESTED: 'Rear-wheel asked' };
        this.floor(660, 580, 620); const h = this.part('dr', x, y, w); this.lit(x, y, w, h); this.title('xDrive', D.busy ? 'Switching' : M[D.mode] || (D.seen ? M.AWD : 'Mode not known'));
        const A = (q) => this.spot(q, 'drive', x, y, w, h), s = (i) => { if (!v.slip) return null; const q = v.slip[i].toFixed(1); return q === '-0.0' ? '+0.0' : v.slip[i] >= 0 ? '+' + q : q; };
        this.call(A('rr'), 800, 96, 'Rear left slip', s(2), '%', { w: 180 }); this.call(A('rl'), 1220, 610, 'Rear right slip', s(3), '%', { w: 180 }); this.call(A('fr'), 70, 246, 'Front left slip', s(0), '%', { right: 1, w: 180 }); this.call(A('fl'), 70, 640, 'Front right slip', s(1), '%', { right: 1, w: 180 }); this.call(A('fs'), 760, 650, 'Front axle torque', f0(v.front), 'Nm', { w: 210 });
        const y0 = this.side(3), big = true, rear = v.split === null ? null : Math.round(v.split), bx = PX + 34, bw = PW - 68; let q = y0 + (big ? 70 : 48);
        p.tx('Front', bx, q, 28, th.dim, 'left', 500); p.tx('Rear', bx + bw, q, 28, th.dim, 'right', 500); p.num(rear === null ? '--' : 100 - rear, bx + 78, q + 2, 40); p.num(rear === null ? '--' : rear, bx + bw - 66, q + 2, 40, th.ink, 'right'); p.tx('%', bx + bw / 2, q, 28, th.dim, 'center', 500);
        q += 18; p.rect(bx, q, bw, 14, th.off); if (rear !== null) { p.rect(bx, q, bw * (100 - rear) / 100, 14, th.pix ? '#5b8a1c' : th.ac2); p.rect(bx + bw * (100 - rear) / 100 + 4, q, Math.max(0, bw * rear / 100 - 4), 14, th.acc); }
        if (!D.on) { this.shut(q + (big ? 0 : 10), 'xDrive control is off', big ? ['The car shares out the torque', 'until you turn this on'] : []); return; }
        const G = (D.checks || []).filter((c) => c.label !== 'Live car data').slice(0, big ? 5 : 4), names = { Stationary: 'Standing still', 'Selector in P': 'In P', 'Selector in P or D': 'In P or D' }; q += big ? 66 : 62;
        const gh = big ? 50 : 50; G.forEach((c, i) => { const gx = big ? bx : bx + (i % 2) * (bw / 2 + 10), gy = q + (big ? i : i >> 1) * gh, n = names[c.label] || c.label; this.tick(gx, gy, c.ok); p.tx(n + (c.ok === null && big ? ', check it yourself' : ''), gx + 34, gy, big ? 32 : 28, c.ok === false ? th.hot : c.ok === null ? th.dim : th.ink, 'left', 500, (big ? bw : bw / 2) - 40); });
        // press and hold: it fills
        const by = 690 - 116, ready = !D.stop, off = D.mode === 'RWD' || D.mode === 'REQUESTED', can = ready && (!off || D.back), t = this.hold ? clamp((now - this.hold) / 1500) : 0;
        p.panel(PX + 18, by, PW - 36, 78, { on: can, c: 16 }); if (t) { this.moving = true; p.face(PX + 18, by, Math.max(60, (PW - 36) * t), 78, 16, fade(th.pix ? '#5b8a1c' : th.acc, .75)); }
        p.tx(t ? 'Keep holding' : D.busy ? 'Sending' : off && !D.back ? 'Back after ignition off' : !ready ? this.plain(D.stop) : off ? 'Hold for all-wheel drive' : 'Hold for rear-wheel drive', PX + PW / 2, by + 51, 36, can && !th.pix ? '#ffffff' : th.ink, 'center', 700, PW - 60);
        if (can) p.hit(PX + 18, by - 6, PW - 36, 90, 'xdrive', null, undefined, (down) => { this.hold = down ? Date.now() : null; this.act.hold(down); });
        const say = D.note && !D.busy ? this.plain(D.note) : ''; if (say && big) p.tx(say, PX + PW / 2, by - 20, 26, D.bad ? th.hot : th.dim, 'center', 500, PW - 44);
        p.tx('Closed areas only. Resets with the ignition.', PX + PW / 2, 678, 26, th.dim, 'center', 500, PW - 30);
    }

    /* ---------- the readings ---------- */
    vitals(p, th, v) {
        const warm = v.oil !== null && v.oil >= 118, d = (q) => this.deg(q), F = this.set('temp') === 'f'; this.title('Vitals', v.oil === null ? 'Waiting for the car' : warm ? 'Oil is hot, ease off' : v.oil < 75 ? 'Still warming up' : 'All in range', warm ? th.hot : th.ink); p.tx('Last 36 seconds', 1206, 74, 28, th.dim, 'right', 500);
        [['Engine oil', 'oil', '°', 40, 140, 118, 0], ['Coolant', 'water', '°', 40, 130, 112, 0], ['Gearbox oil', 'gear', '°', 40, 130, 110, 0], ['Intake air', 'air', '°', 0, 90, 65, 0], ['Boost', 'boost', 'bar', 0, 2, 99, 2], ['High-pressure fuel', 'hp', 'bar', 0, 380, 999, 0], ['Low-pressure fuel', 'lp', 'bar', 3, 7, 99, 1], ['Ignition timing', 'ign', '°', 0, 24, 99, 1]].forEach(([n, k, u, lo, hi, lim, dp], i) => {
            const x = 60 + (i % 2) * 580, y = 172 + (i >> 1) * 130, w = 566, h = 118, q = v[k], bad = q !== null && q >= lim, c = bad ? th.hot : i < 4 ? th.acc : th.warm;
            p.panel(x, y, w, h, { c: 18, flat: true }); this.trace(x + 262, y + 22, w - 290, h - 40, [[k, c, true, 4]], lo, hi);
            if (lim <= hi) { const r = y + 22 + (h - 40) * (1 - (lim - lo) / (hi - lo)); p.dash(x + 262, r, x + w - 28, r, th.pix ? th.ink : fade(th.hot, .56), 2, 8, 8); }
            p.tx(n, x + 28, y + 42, 28, th.dim, 'left', 500); p.val(f0(u === '°' && k !== 'ign' ? d(q) : q, dp), u, x + 28, y + 94, 52, 'left', bad ? th.hot : th.ink);
        });
        const y0 = this.side(4), big = true, { PX, PW } = this, R = big ? 150 : 104, cx = PX + (big ? PW / 2 : 146), cy = y0 + (big ? 210 : 190), w = [v.oil === null ? null : (v.oil - 20) / 60, v.gear === null ? null : (v.gear - 20) / 40].filter((q) => q !== null), g = w.length ? clamp(Math.min.apply(null, w)) : null;
        const z = big ? 26 : 20; p.ring(cx, cy, R, z, th.off, -135, 135, { round: !th.pix }); if (g) p.ring(cx, cy, R, z, th.acc, -135, -135 + 270 * g, Object.assign({ round: !th.pix }, th.pix ? {} : { ramp: [th.ac2, th.acc], rampFrom: -135, rampTo: 135 }));
        p.num(g === null ? '--' : Math.round(g * 100), cx, cy + 20, big ? 100 : 72, th.ink, 'center'); p.tx('% warm', cx, cy + (big ? 66 : 56), 28, th.dim, 'center', 500);
        const say = g === null ? ['No oil', 'temperature'] : g >= 1 ? ['Ready for', 'full power'] : ['Keep it', 'gentle'], rise = v.air !== null && v.amb !== null ? (v.air - v.amb) * (F ? 1.8 : 1) : null, r = rise === null ? '--' : (rise >= 0 ? '+' : '') + f0(rise) + '°', o = v.amb === null ? '--' : f0(d(v.amb)) + '°';
        if (big) { p.tx(say.join(' '), cx, y0 + 420, 44, th.ink, 'center', 700, PW - 40); [['Outside', o], ['Intake above outside', r]].forEach(([a, b], i) => { p.tx(a, PX + 44, y0 + 500 + i * 62, 34, th.dim, 'left', 500); p.tx(b, PX + PW - 44, y0 + 500 + i * 62, 38, th.ink, 'right'); }); }
        else { p.tx(say[0], PX + 290, y0 + 110, 40); p.tx(say[1], PX + 290, y0 + 154, 40); p.tx('Outside ' + o, PX + 290, y0 + 220, 30, th.dim, 'left', 500); p.tx('Intake ' + r + ' above', PX + 290, y0 + 262, 30, th.dim, 'left', 500); }
    }

    /* ---------- the cylinders ---------- */
    cylinders(p, th, v, now) {
        const mis = v.mis, n = mis ? mis.length : 6, tot = mis ? mis.reduce((a, b) => a + (b || 0), 0) : null, worst = tot ? mis.indexOf(Math.max.apply(null, mis.map((q) => q || 0))) : -1, x = 200, y = 146, w = 985, WORD = { 3: 'three', 4: 'four', 6: 'six', 8: 'eight' };
        this.floor(640, 610, 580); let k = Math.floor(this.crank) % 12; for (let d = 0; d < 12 && !this.art.has('en' + k, th); d++) k = (k + 11) % 12; for (let i = 0; i < 12; i++) if (!this.art.has('en' + i, th)) { if (i && !v.running) break; this.art.get('en' + i, th); this.moving = true; break; }
        const h = this.part('en' + k, x, y, w); this.title(tot ? 'Misfire' : 'Cylinders', tot === null ? 'Not read yet' : tot ? 'Cylinder ' + (worst + 1) : 'All ' + (WORD[n] || n) + ' clean', tot ? th.hot : th.ink, 280);
        if (n === 6) for (let i = 0; i < 6; i++) {
            const P = (q) => this.spot('c' + i + q, 'engine', x, y, w, h), t = P('t'), b = P('b'), l = P('l'), r = P('r'), s = P('s'), m = mis ? mis[i] : 0;
            const a = m ? .5 + .2 * Math.sin(now * .006) : v.running && this.s.motion ? .34 * Math.pow(Math.max(0, Math.sin(this.crank * Math.PI / 12 - [0, 4, 2, 5, 1, 3][i] * Math.PI / 3)), 6) : 0; if (m) this.moving = true;
            if (a > .02) p.glow((t[0] + b[0]) / 2, t[1] * .6 + b[1] * .4, (r[0] - l[0]) * .68, (b[1] - t[1]) * .68, m ? th.hot : th.acc, a);
            if (m) p.edge(l[0] - 4, t[1] - 6, r[0] - l[0] + 8, b[1] - t[1] + 14, 10, 4, () => th.hot);
            p.line([[s[0], s[1] - 4], [s[0], s[1] - 26]], m ? th.hot : th.acc, 2); p.num(i + 1, s[0], s[1] - 40, 38, m ? th.hot : th.ink, 'center');
        }
        const y0 = this.side(5), at = this.rows(y0, n, 58), { PX, PW } = this, big = 1; p.tx('Cylinder', PX + 34, y0 + 42, 27, th.dim, 'left', 500); p.tx('This drive', PX + PW * .60, y0 + 42, 27, th.dim, 'right', 500); p.tx('10 drives', PX + PW - 34, y0 + 42, 27, th.dim, 'right', 500);
        for (let i = 0; i < n; i++) { const [ry, rh] = at(i), m = ry + rh / 2 + 12, q = mis ? mis[i] : null, a = v.avg ? v.avg[i] : null, c = q ? th.hot : th.ink, z = Math.min(40, rh * .8) * big; if (i) this.sep(ry); p.num(i + 1, PX + 44, m, z, c); p.num(q === null || q === undefined ? '--' : q, PX + PW * .59, m, z, c, 'right'); p.num(a === null || a === undefined ? '--' : a, PX + PW - 36, m, z * .85, th.dim, 'right'); }
    }

    /* ---------- the runs ---------- */
    runs(p, th, v) {
        const x = 150, y = 210, w = 980, h = 390, R = v.runs, U = R.pull, { PX, PW } = this; this.title('Performance', v.speed === null ? 'Waiting for the car' : v.speed > 2 ? 'Measuring' : 'Ready to launch'); p.panel(56, 170, 1156, 510, { c: 28 });
        const pts = U ? U.pts.filter((q) => q[0] >= 1500 && q[0] <= 7000) : [], hp = (q) => q[0] * q[1] / 7023.5, top = Math.max(600, Math.ceil(Math.max.apply(null, [0].concat(pts.map((q) => Math.max(q[1], hp(q))))) * 1.12 / 200) * 200), X = (r) => x + w * (r - 1500) / 5500, Y = (q) => y + h - h * q / top;
        for (let i = 0; i <= 4; i++) { const q = y + h - h * i / 4; p.line([[x, q], [x + w, q]], fade(th.edge, .4), 1.5); p.tx(i * top / 4, x - 16, q + 9, 27, th.dim, 'right', 500); } for (let r = 2; r <= 7; r++) { p.line([[X(r * 1000), y], [X(r * 1000), y + h]], fade(th.edge, .19), 1.5); p.tx(r + ',000', X(r * 1000), y + h + 44, 27, th.dim, 'center', 500); }
        if (pts.length > 1) {
            for (const [f, c, u] of [[hp, th.acc, 'hp'], [(q) => q[1], th.pix ? '#24500f' : th.warm, 'Nm']]) {
                const L = pts.map((q) => [X(q[0]), Y(f(q))]); p.under(L, y + h, fade(c, .29), fade(c, 0), y); p.line(L, c, 6);
                const m = pts.reduce((a, b) => (f(b) > f(a) ? b : a)), q = [X(m[0]), Y(f(m))], nm = u === 'Nm'; p.circle(q[0], q[1], 11, c); p.circle(q[0], q[1], 7, '#ffffff'); p.val(f0(f(m)), u, clamp(q[0] + (nm ? 0 : -20), x + 120, x + w - 170), nm ? Math.max(y + 34, q[1] - 26) : q[1] + 62, 44, nm ? 'left' : 'right');
            }
            p.tx('Last pull' + (U.gear ? ', gear ' + U.gear : '') + ', from the car\'s torque signal', 1186, 78, 28, th.dim, 'right', 500);
        } else { p.tx('No pull measured yet', x + w / 2, y + 170, 44, th.ink, 'center'); p.tx('Accelerate in one gear for 1,500 rpm or more', x + w / 2, y + 216, 30, th.dim, 'center', 500); }
        if (v.rpm !== null && v.rpm >= 1500) { const q = X(clamp(v.rpm, 1500, 7000)); p.dash(q, y, q, y + h, th.ink, 2, 6, 8); }
        const y0 = this.side(6), at = this.rows(y0, 4, 14), L = R.last, B = R.best, s = (q) => (q ? q.toFixed(1) : null), best = (q) => (q ? 'Best ' + q.toFixed(1) : 'No run yet');
        [['0-100 km/h', s(L.hundred), 's', best(B.hundred)], ['100-200 km/h', s(L.hundred2), 's', best(B.hundred2)], ['Quarter mile', s(L.quarter), 's', L.trap ? L.trap + ' km/h' : 'No run yet'], ['Rear slip', L.slip === undefined ? null : String(L.slip), '%', 'First 2 s']].forEach(([a, b, u, c], i) => { const [ry, rh] = at(i), m = ry + rh / 2 + 14, two = rh > 80; if (i) this.sep(ry); p.tx(a, PX + 36, m - (two ? 14 : 0), 34); if (two) p.tx(c, PX + 36, m + 20, 28, th.dim, 'left', 500); p.val(b, u, PX + PW - 36, m + 4, two ? 72 : 60, 'right'); });
    }

    /* ---------- the settings ---------- */
    settings(p, th, v) {
        const { PX, PW } = this, ids = Object.keys(T).concat('link'), L = this.s.link; this.title('Settings', 'Look');
        const step = Math.min(130, Math.floor(530 / Math.ceil(ids.length / 2))), H1 = step - 12, up = (118 - H1) / 2;        // (more looks: lower rows)
        ids.forEach((id, i) => {
            const x = 60 + (i % 2) * 580, y0_ = 172 + (i >> 1) * step, y = y0_ - up, w = 566, h = H1, t = T[id], on = !!t && t === th; p.panel(x, y0_, w, h, { on, c: 18, flat: !on });
            const ink = on && !th.pix ? '#ffffff' : th.ink, dim = on && !th.pix ? '#ffffffd8' : th.dim;
            if (t) { p.round(x + 28, y + 28, 104, 62, 8, t.bg); p.rect(x + 40, y + 40, 80, 8, t.acc); p.rect(x + 40, y + 56, 52, 8, t.pix ? t.off : t.ac2); p.rect(x + 40, y + 72, 66, 6, t.dim); } else { p.round(x + 28, y + 28, 104, 62, 8, th.off); [T.msport.acc, T.anya.acc, T.black_unit_01.acc, T.pocket_racer.bg].forEach((c, k) => p.rect(x + 40 + k * 21, y + 40, 16, 38, c)); }
            p.tx(t ? t.name : L ? 'Linked with BCS Cluster' : 'BCS Engine only', x + 156, y + (t ? 71 : 56), 36, ink, 'left', 700, w - 180); if (!t) p.tx(L ? 'Changes on both screens' : 'No BCS Cluster to share with', x + 156, y + 90, 27, dim, 'left', 500, w - 180);
            if (t) p.hit(x, y0_, w, h, 'theme:' + id, () => this.act.theme(id));
        });
        const y0 = this.side(7), rows = [['flap', 'Exhaust flap', v.flap.on && !this.s.demo], ['tuner', 'Engine map', this.set('tuner') !== 'off'], ['xdrive', 'xDrive', this.set('xdrive') === 'on'], ['motion', 'Motion', this.set('motion') !== false], ['temp', 'Fahrenheit', this.set('temp') === 'f'], ['demo', 'Demo', this.set('demo') === true]], asked = rows.find((r) => this.ask === 'on:' + r[0]), at = this.rows(y0, rows.length, 12, 58);
        rows[0][2] = this.set('flap') === 'on';
        rows.forEach(([k, a, on], i) => { const [ry, rh] = at(i), m = ry + rh / 2, q = asked && asked[0] === k; if (i) this.sep(ry); const wide = PW > 500; p.tx(q && !wide ? 'Tap again' : a, PX + 36, m + 12, rh > 70 ? 38 : 32, q && !wide ? th.hot : th.ink); if (wide && i < 3 && !on) p.tx(q ? 'Tap again' : 'Off', PX + PW - 140, m + 10, 26, q ? th.hot : th.dim, 'right', 500, PW * .36); this.toggle(PX + PW - 120, m - 22, on); p.hit(PX, ry, PW, rh, 'set:' + k, () => this.act.toggle(k)); });
        p.tx(asked ? 'Sends commands to the car, at your own risk' : 'BCS Engine ' + this.version + ', not a BMW product', PX + PW / 2, 666, 26, asked ? th.hot : th.dim, 'center', 500, PW - 40);
    }

    /* ---------- before the first use, and locked ---------- */
    plate(cv, s, title, lines, button, tap) {
        const p = this.p = new Pen(cv, s.th, this.art), th = s.th; this.th = th; this.off = 0;
        p.rect(0, 0, W, H, th.bg); if (!th.pix) { p.picture(this.art.get('g0_' + th.id, th, true), 0, 0, W / 2, H); p.picture(this.art.get('g1_' + th.id, th, true), W / 2, 0, W / 2, H); }
        p.panel(330, 60, 1260, 600); p.picture(this.art.get('logo', th, true), 854, 104, 212, 44); p.hit(800, 80, 320, 96, 'lock:logo', tap.logo);
        p.tx(title, 960, 236, 54, th.ink, 'center', 700, 1160); lines.forEach((q, i) => p.tx(q, 960, 304 + i * 46, 32, th.dim, 'center', 500, 1160));
        if (button) { p.panel(700, 540, 520, 84, { on: 1, c: 16 }); p.tx(button, 960, 595, 40, th.pix ? th.ink : '#ffffff', 'center'); p.hit(700, 540, 520, 84, 'agree', tap.go); }
    }
}
module.exports = { Pages, NAMES };
