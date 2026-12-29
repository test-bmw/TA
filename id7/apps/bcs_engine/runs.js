// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* Times and the last pull, from the car's own speed, engine speed and torque signals. Listens only.
 *   0-100, 100-200 km/h, the quarter mile (402.3 m) from a standstill; the most the rear wheels ran ahead in the first 2 s
 *   the pull: torque by engine speed, from the revs climbing without a break by PULL_RPM or more in one gear */
const fs = require('fs');
const QUARTER = 402.336, PULL_RPM = 1500, BIN = 100, GAP_MS = 1200;

class Runs {
    constructor(file, log) { this.file = file; this.log = log; this.last = {}; this.best = {}; this.pull = null; this.run = null; this.from100 = null; this.p = null; this.cur = null; try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); this.last = j.last || {}; this.best = j.best || {}; this.pull = j.pull || null; } catch (e) { /* none yet */ } }
    save() { if (!this.file) return; try { fs.writeFileSync(this.file, JSON.stringify({ last: this.last, best: this.best, pull: this.pull })); } catch (e) { this.log.warn('runs: ' + e.message); } }
    _done(k, s) { this.last[k] = Math.round(s * 100) / 100; if (!(this.best[k] <= this.last[k])) this.best[k] = this.last[k]; this.log.info('run: ' + k + ' ' + this.last[k] + ' s'); this.save(); }

    speed(v, t) {
        if (typeof v !== 'number') return;
        const p = this.p; this.p = { v, t };
        if (!p || t <= p.t) { if (v < .5) this.run = { t, m: 0 }; return; }
        if (t - p.t > GAP_MS) { this.run = this.from100 = null; return; }
        const at = (x) => p.t + (t - p.t) * (x - p.v) / (v - p.v), dt = (t - p.t) / 1000;
        if (v < .5) { this.run = { t: t, m: 0 }; this.from100 = null; return; }
        if (this.run) {
            const r = this.run, step = (p.v + v) / 7.2 * dt;
            if (p.v < .5) r.t = p.t;                               // it moved off
            if (!r.hundred && p.v < 100 && v >= 100) { r.hundred = true; this._done('hundred', (at(100) - r.t) / 1000); }
            if (r.m < QUARTER && r.m + step >= QUARTER) { this._done('quarter', (p.t + (t - p.t) * (QUARTER - r.m) / step - r.t) / 1000); this.last.trap = Math.round(v); this.save(); }
            r.m += step;
            if (v < p.v - 3 || t - r.t > 90000) this.run = null;     // braked, or not a run
        }
        if (p.v < 100 && v >= 100) this.from100 = at(100);
        if (this.from100 !== null) { if (v < p.v - 3 || v < 100) this.from100 = null; else if (p.v < 200 && v >= 200) { this._done('hundred2', (at(200) - this.from100) / 1000); this.from100 = null; } }
    }
    /* how much faster the rear wheels turn than the front, % */
    slip(s, t) { const r = this.run; if (r && r.m > 0 && t - r.t < 2000 && typeof s === 'number') { r.slip = Math.max(r.slip || 0, s); this.last.slip = Math.round(r.slip); } }
    /* rpm, Nm, gear */
    power(rpm, nm, gear, t) {
        if (typeof rpm !== 'number' || typeof nm !== 'number') return;
        const c = this.cur;
        if (c && (rpm < c.rpm - 60 || t - c.t > GAP_MS || gear !== c.gear || nm < 40)) { this._pull(c); this.cur = null; }
        if (nm < 40 || rpm < 1000) return;
        const q = this.cur || (this.cur = { from: rpm, gear, bins: {} });
        q.rpm = Math.max(rpm, q.rpm || 0); q.t = t;
        const b = Math.round(rpm / BIN), e = q.bins[b] || (q.bins[b] = [0, 0]); e[0] += nm; e[1]++;
    }
    _pull(c) { if (c.rpm - c.from < PULL_RPM) return; const pts = Object.keys(c.bins).map(Number).sort((a, b) => a - b).map((b) => [b * BIN, Math.round(c.bins[b][0] / c.bins[b][1])]); if (pts.length < 6) return; this.pull = { gear: c.gear || null, pts }; this.save(); }
}
module.exports = { Runs };
