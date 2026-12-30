// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* What the page in front needs from the engine unit (0x12) and the gearbox (0x18), read only: 22 (values) and 06 (misfires per cylinder), the
 * identifiers of app.json config.dme (from idrive7-apps' M Vitals). One request at a time, only while a page shows it, only with the engine running
 * or the ignition on, never while a command is out: a hidden app, a closed page or a parked car is asked nothing. */
const { DidReader } = require('./dids');
const KEEP_MS = 8000, KEEP_MIS_MS = 30000, GIVE_UP = 3, AGAIN_MS = 30000, GAP_MS = 60;
const WANT = { map: ['boostActual', 'boostTarget', 'timing', 'hpfp', 'loadActual'], vitals: ['boostActual', 'iat', 'hpfp', 'timing', 'lpfp', 'oil', 'egs'], cylinders: ['misfire'], car: ['boostActual', 'misfire', 'oil'] };
const EVERY = { misfire: { cylinders: 2000, car: 10000 }, iat: 1500, lpfp: 1500, oil: 5000, egs: 5000 };

class Vitals {
    /* o: link() the diagnostic link or null, dme (config), awake() engine running or ignition on, busy() a command is out, has(k) the car itself sends it */
    constructor(o) { Object.assign(this, o); this.v = {}; this.at = {}; this.asked = {}; this.fails = {}; this.page = null; this.rd = null; this.baro = 101.3; this.baroAt = 0; this.cyl = 0; this.how = null; this.timer = null; this.reading = false; }
    /* the page in front (null: none, nothing is asked) */
    show(page) { if (page === this.page) return; this.page = page; if (WANT[page]) this._soon(0); }
    get(k) { return this.at[k] && Date.now() - this.at[k] < (/^mis/.test(k) ? KEEP_MIS_MS : KEEP_MS) ? this.v[k] : null; }
    _put(k, v) { this.v[k] = v; this.at[k] = Date.now(); if (this.changed) this.changed(k); }
    _soon(ms) { if (this.timer || this.reading) return; this.timer = setTimeout(() => { this.timer = null; this._turn(); }, ms); if (this.timer.unref) this.timer.unref(); }
    stop() { this.page = null; clearTimeout(this.timer); this.timer = null; }

    _next(now) {
        const list = (WANT[this.page] || []).filter((k) => {
            if (k !== 'misfire' && !(this.dme[k] || []).length) return false;
            if ((k === 'oil' || k === 'egs') && this.has(k)) return false;
            const e = EVERY[k], every = e === undefined ? 0 : typeof e === 'number' ? e : e[this.page];
            return now - (this.asked[k] || 0) >= ((this.fails[k] || 0) >= GIVE_UP ? AGAIN_MS : every);
        });
        return list.sort((a, b) => (this.asked[a] || 0) - (this.asked[b] || 0))[0];
    }
    async _turn() {
        if (!WANT[this.page]) return;
        const link = this.link(), now = Date.now(), k = link && link.available && this.awake() && !this.busy() ? this._next(now) : null;
        if (!k) { this._soon(250); return; }
        this.reading = true; this.asked[k] = now;
        try {
            if (!this.rd || this.rd.diag !== link.diag) this.rd = new DidReader(link.diag, { ecu: this.dme.ecu || 18 });
            const ok = k === 'misfire' ? await this._misfires() : await this._value(k);
            this.fails[k] = ok ? 0 : (this.fails[k] || 0) + 1;
            if (!ok && this.fails[k] === GIVE_UP) this.log.info('vitals: ' + k + ' is not answered; asked again in ' + AGAIN_MS / 1000 + ' s');
        } catch (e) { this.fails[k] = (this.fails[k] || 0) + 1; this.log.warn('vitals: ' + k + ': ' + (e && e.message || e)); }
        this.reading = false;
        this._soon(GAP_MS);
    }
    async _value(k) {
        if (/^boost/.test(k) && Date.now() - this.baroAt > 60000) { this.baroAt = Date.now(); const b = await this.rd.value('baro', this.dme.baro); if (b !== null) this.baro = b; }
        const v = await this.rd.value(k, this.dme[k]);
        if (v === null) return false;
        this._put(k, /^boost/.test(k) ? (v - this.baro) / 100 : v);
        return true;
    }
    /* misfires this drive (test 0C) and the last ten drives' average (0B), a cylinder at a time; the unit that has them: the engine unit, else a V8's second */
    async _misfires() {
        const tid = parseInt((this.dme.misfire || {}).tid || '0C', 16), own = this.dme.ecu || 18, one = (ecu, c, did) => this.rd.monitor(ecu, 0xA2 + c, did);
        if (!this.how) {
            for (const h of [[own, false], [0x13, false], [own, true]]) if (await one(h[0], 0, h[1])) { this.how = h; break; }
            if (!this.how) return false;
            const sup = await this.rd.supported(this.how[0], 0xA0, this.how[1]);
            let n = 0;
            while (sup && n < 8 && sup.indexOf(0xA2 + n) >= 0) n++;
            this.cyl = n;
            this.log.info('vitals: misfires at 0x' + this.how[0].toString(16) + ', ' + (n || 'an unknown number of') + ' cylinders');
        }
        const now = [], avg = [], num = (r, t) => { const x = r.find((q) => q.tid === t); return x && x.value < 65535 ? x.value : null; };
        for (let c = 0; c < (this.cyl || 8); c++) {
            const r = await one(this.how[0], c, this.how[1]);
            if (!r) { if (!this.cyl && c >= 3 && /^NRC/.test((this.rd.raws[this.rd.monitorKey(this.how[0], 0xA2 + c, this.how[1])] || {}).why || '')) { this.cyl = c; break; } return false; }
            now.push(num(r, tid)); avg.push(num(r, 0x0B));
        }
        if (!this.cyl) this.cyl = now.length;
        this._put('mis', now); this._put('misAvg', avg);
        return true;
    }
}
module.exports = { Vitals, WANT };
