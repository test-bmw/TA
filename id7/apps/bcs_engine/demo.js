// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The Demo switch: a made-up drive for the pages, with switches that only move here. Nothing is read from the car or sent to it. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
const TQ = (r) => { const q = clamp((r - 700) / 1700, 0, 1); return 505 * q * q * (3 - 2 * q) - 505 * .30 * Math.pow(clamp((r - 4900) / 2100, 0, 1), 1.7); };
const pull = { gear: 4, pts: [] };
for (let r = 1500; r <= 7000; r += 100) pull.pts.push([r, Math.round(TQ(r))]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Demo {
    constructor() { this.t0 = this.last = Date.now(); this.rpm = 900; this.oil = 97; this.water = 91; this.gear = 84; this.air = 38; this.boost = 0; this.target = 0; this.split = 62; this.sel = 'OPEN'; this.n = 2; this.burble = 3; this.cool = false; this.rwd = false; this.busy = null; }
    async _do(k, fn) { this.busy = k; await wait(450); fn(); this.busy = null; }
    flap(k) { return this._do('flap', () => { this.sel = k; }); }
    map(n) { return this._do('map', () => { this.n = n; }); }
    xdrive() { return this._do('xd', () => { this.rwd = !this.rwd; }); }
    view() {
        const now = Date.now(), dt = Math.min(.5, (now - this.last) / 1000), s = (now - this.t0) / 1000 % 24, on = s < 18, K = (r) => 1 - Math.exp(-dt * r);
        this.last = now;
        const want = !on ? 0 : s < 3 ? 1500 : s < 6 ? 3900 : s < 7 ? 2700 : s < 11 ? 6100 : s < 13 ? 2300 : s < 16 ? 4700 : 1700;
        this.rpm += (want - this.rpm) * K(want > this.rpm ? 1.4 : 2.1);
        const run = this.rpm > 400 && on, load = run ? clamp((want - this.rpm) / 2600 + .3, 0, 1) * clamp((this.rpm - 1200) / 2000, 0, 1) : 0;
        this.target += (load * 1.62 - this.target) * K(5); this.boost += (this.target * .97 - this.boost) * K(2.6);
        this.oil += (97 + this.rpm / 1700 - this.oil) * K(.5); this.water += (91 + this.rpm / 2600 - this.water) * K(1); this.gear += (84 + this.rpm / 2800 - this.gear) * K(1); this.air += (34 + this.boost * 11 - this.air) * K(.8);
        this.split += (66 + 7 * Math.sin(now * .0007) - this.boost * 7 - this.split) * K(2);
        const b = this.boost, tq = run ? 70 + b * 300 : 0, still = !run, out = this.sel === 'DRIVE' ? 'OPEN' : this.sel, over = out === 'CLOSED' && this.rpm > 4000;
        return {
            rpm: run ? this.rpm : 0, speed: run ? this.rpm / 45 : 0, running: run, awake: true, link: true, oil: this.oil, water: this.water, gear: this.gear, air: this.air, amb: 30,
            boost: b, target: this.target, hp: run ? 80 + b * 150 + this.rpm / 80 : 60, lp: 5 + Math.sin(now * .0011) * .13, ign: run ? mix(19, 6.5, b / 1.6) : 0, load: run ? 22 + b * 92 : 0, torque: tq, at: 4, gearText: run ? 'D' + (this.rpm > 1200 ? 4 : 1) : 'P', kw: tq * this.rpm / 9549, peak: this.peak = { kw: Math.max((this.peak || {}).kw || 0, tq * this.rpm / 9549), nm: Math.max((this.peak || {}).nm || 0, tq) },
            split: this.rwd ? 100 : this.split, front: this.rwd ? 0 : tq * 2.2 * (100 - this.split) / 100, slip: run ? [0, 1, 2, 3].map((i) => Math.sin(now * .0013 + i * 1.7) * .4 + (i > 1 ? b * (this.rwd ? 2.4 : 1.1) : 0)) : null,
            mis: [0, 0, 0, 0, 0, 0], avg: [0, 0, 1, 0, 0, 0],
            flap: { on: true, sel: this.sel, eff: over ? 'OEM' : out, busy: this.busy === 'flap', taken: over, lostRpm: false, ok: true, err: false, found: true, fits: true, mhd: false, limit: 4000, next: out === 'OEM' ? null : 15 - Math.floor(now / 1000) % 15, drive: true },
            tune: { on: true, kind: 'mhd', map: this.n, sure: true, maps: [{ fuel: '93 oct / 98 RON', power: 100 }, { fuel: '93 oct / 98 RON', power: 88 }, { fuel: '95 oct / 102 RON', power: 104 }, { fuel: '91 oct / 95 RON', power: 70 }], name: null, rom: null, cool: this.cool && run, burble: this.burble, busy: this.busy === 'map', note: null, bad: false },
            xd: { on: true, mode: this.rwd ? 'RWD' : 'AWD', checks: [{ label: 'Ignition on', ok: true }, { label: 'Engine off', ok: still }, { label: 'Selector in P', ok: still }, { label: 'Stationary', ok: still }], stop: still ? null : 'Needs: engine off', busy: this.busy === 'xd', note: null, bad: false, back: true, seen: true },
            runs: { last: { hundred: 4.12, hundred2: 9.61, quarter: 12.4, trap: 184, slip: 6 }, best: { hundred: 3.94, hundred2: 9.2, quarter: 12.3 }, pull },
        };
    }
}
module.exports = { Demo };
