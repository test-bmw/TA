// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's app and its engine (1.39.0). The engine (engine.js) runs in the car's own service (native/bcs-cluster-d), which is there seconds after the head unit starts; this app starts
 * a minute or two later, tells it what is pressed and shows what it says. Nothing on the cluster changes when the app comes or goes.
 *
 * What the app gives the service, over its socket (one JSON a line):
 *   the lock and the license, which only the app hears of (the BCS Store's updater): the service keeps the last word, and draws nothing before the first
 *   its settings, once, the first time (or where they were changed here while the service was away); from then on the service's count, and are kept here too
 *   the car's signals the service is not given (need), and BCS TUBE's title and picture, which BCS TUBE writes for this app alone
 *
 * The service not installed, or silent for AWAY_MS: the engine runs here, as up to 1.38.0, until the service is there (again). Never in both places at once.
 */
const fs = require('fs'), net = require('net');
const { AGREED } = require('./model');

const SOCK = process.env.BCS_CLUSTER_D_SOCK || '/run/bcs-cluster-d/ctl.sock', HOME = process.env.BCS_CLUSTER_D_HOME || '/var/opt/bcs-cluster-d/current/component.json';
const AWAY_MS = Number(process.env.BCS_CLUSTER_D_AWAY) || 30000, RETRY_MS = 1000, PING_MS = 5000, MISSED = 4, GATE_MS = 1000, LICENSE_MS = 10000, TUBE_MS = 1000, MAX_LINE = 4 * 1048576;
const run = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const DIRTY = 'svc_dirty';                     // changed here while the service was not there: ours count once
const WAITING = { dec: { show: false, now: true, why: 'Waiting for the cluster service' }, hdec: { show: false, now: true, why: 'Waiting for the cluster service' }, held: false, bcStop: false, ruler: false, moving: false, litres: null, peak: 0,
    nav: { beside: false, guides: false }, rev: { may: 'Start the cluster first', held: false }, scene: null, hud: null, log: [], raw: null, ahead: null };
/* bytes (an album picture) as text: a Buffer's own JSON is one number a byte */
const pack = (k, v) => (v && v.type === 'Buffer' && Array.isArray(v.data) ? { $b: Buffer.from(v.data).toString('base64') } : v);
const unpack = (k, v) => (v && typeof v === 'object' && typeof v.$b === 'string' ? Buffer.from(v.$b, 'base64') : v);

/* a socket's lines, each parsed; more than MAX_LINE without an end: closed */
function lines(sock, take) {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
        buf += d; if (buf.length > MAX_LINE) { sock.destroy(); return; }
        let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let m = null; try { m = JSON.parse(l, unpack); } catch (e) { continue; } if (m && typeof m === 'object') take(m); }
    });
}

class Link {
    /* o: settings, log, lock, lic, version, drawnMs, kick, touch, changed() (the settings are others), local() (what the engine needs here), signals, lang() */
    constructor(o) {
        this.o = o; this.log = o.log; this.E = null; this.sock = null; this.up = false; this.v = WAITING; this.missed = 0; this.said = ''; this.fed = {}; this.page = ['theme', 'main']; this.lost = run();
        this.there = fs.existsSync(HOME) || fs.existsSync(SOCK);
        if (!this.there) this._here('no cluster service installed');
    }
    start() {
        this.started = true; this.lost = run();
        if (this.E) this.E.start();
        this._open();
        setInterval(() => { try { this._watch(); } catch (e) { this.log.warn('service: ' + e.message); } }, RETRY_MS);
        setInterval(() => { if (this.up) this._gate(); }, GATE_MS);
        if (!this.E) this.o.lic.tick();
        setInterval(() => { if (!this.E) this.o.lic.tick(); }, LICENSE_MS);
        setInterval(() => this._ping(), PING_MS);
        setInterval(() => this._tube(), TUBE_MS);
    }

    /* ---------- the engine in this app ---------- */
    _here(why) {
        const o = this.o, l = o.local(), st = o.settings;
        this.log.info('the engine runs in the app: ' + why);
        const mine = { get: (k) => st.get(k), set: (k, v) => { st.set(k, v); if (st.get(DIRTY) !== true) st.set(DIRTY, true); o.changed(); } };
        this.E = require('./engine').engine({ settings: mine, log: o.log, dir: l.dir, signals: l.signals, hmiLanguage: l.hmiLanguage, lock: o.lock, lic: o.lic, drawnMs: o.drawnMs, kick: o.kick, touch: o.touch });
        if (this.started) this.E.start();
    }
    _away() { const E = this.E; if (!E) return; this.E = null; this.log.info('the engine runs in the service'); E.close(); }

    /* ---------- the service ---------- */
    _watch() {
        this._open();
        if (!this.up && !this.E && run() - this.lost > AWAY_MS) this._here('the cluster service does not answer');
    }
    _open() {
        if (this.sock) return;
        const s = this.sock = net.connect(SOCK);
        s.on('error', () => {});
        s.on('close', () => { if (this.sock !== s) return; this.sock = null; if (this.up) { this.up = false; this.lost = run(); this.v = WAITING; this.log.warn('service: gone'); this.o.kick(); } });
        lines(s, (m) => { if (this.sock === s) try { this._hear(m); } catch (e) { this.log.warn('service: ' + (e.stack || e)); } });
    }
    _send(m) { if (this.sock) try { this.sock.write(JSON.stringify(m, pack) + '\n'); } catch (e) { /* gone */ } }
    _hear(m) {
        const st = this.o.settings;
        this.missed = 0;
        if (m.ev === 'hello') {
            const ours = !m.seeded || st.get(DIRTY) === true;
            this._away(); this.up = true; this.there = true; this.said = '';
            this.log.info('service ' + m.version + ', up ' + Math.round(m.up / 1000) + ' s' + (ours ? ', takes the settings of the app' : ''));
            this._gate();
            this._send({ cmd: 'hello', version: this.o.version, lang: this.o.lang(), page: this.page, vals: ours ? st.values : undefined });
        } else if (m.ev === 'vals' && m.vals) {
            // (one that came from here and is on its way back is the same already)
            let n = 0; Object.keys(m.vals).forEach((k) => { if (k !== DIRTY && k[0] !== '_' && JSON.stringify(st.get(k)) !== JSON.stringify(m.vals[k])) { st.set(k, m.vals[k]); n++; } });
            if (st.get(DIRTY)) st.set(DIRTY, false);
            if (n) this.o.changed();
            this.o.kick();
        } else if (m.ev === 'view' && m.v) { this.v = m.v; if (m.kick) this.o.kick(); else this.o.touch(); } else if (m.ev === 'need') this._feed(m.list || []); else if (m.ev === 'tube') this.tubeOn = !!m.on;
    }
    _ping() { if (!this.up) return; if (this.missed >= MISSED) { this.log.warn('service: no answer'); if (this.sock) this.sock.destroy(); return; } this.missed++; this._send({ cmd: 'ping' }); }
    /* the lock and the license, as they are here */
    _gate() {
        const l = this.o.lic, m = JSON.stringify({ cmd: 'gate', open: !this.o.lock.locked(), lic: { by: l.s.by, end: l.s.end, off: l.s.off, seen: l.s.seen, code: l.code, vin: l.vin } });
        if (m === this.said || !this.sock) return;
        this.said = m; try { this.sock.write(m + '\n'); } catch (e) { /* gone */ }
    }
    /* signals the car gives this app but not the service */
    _feed(list) {
        this.needs = {}; list.forEach((q) => q.fields.forEach((f) => { this.needs[q.iface + '/' + q.inst + '/' + f] = true; }));
        list.forEach((q) => {
            const id = q.iface + '/' + q.inst, fresh = q.fields.filter((f) => !this.fed[id + '/' + f]); if (!fresh.length) return;
            const h = {}; fresh.forEach((f) => { this.fed[id + '/' + f] = true; h[f] = (v) => { if (this.up && this.needs[id + '/' + f]) this._send({ cmd: 'feed', iface: q.iface, inst: q.inst, f: f, v: v }); }; });
            try { const p = this.o.signals.watch(q.iface, q.inst, h, this.log, q.pollMs ? { pollMs: q.pollMs } : undefined); if (p && p.catch) p.catch(() => {}); } catch (e) { this.log.info('for the service: ' + q.iface + ': ' + e.message); }
        });
        this.log.info('for the service: ' + (list.map((q) => q.iface.split('.').pop() + ' ' + q.fields.join(' ')).join(', ') || 'nothing needed'));
    }
    _tube() {
        if (!this.up || !this.tubeOn) { if (this.tubes) { this.tubes.drop(); this.tubeSaid = this.tubeArt = ''; } return; }
        if (!this.tubes) this.tubes = new (require('./tube_now').Tubes)();
        this.tubes.poll();
        const all = this.tubes.all, now = JSON.stringify(all.map((q) => q.now)), art = all.map((q) => (q.art ? q.art.id : '')).join();
        if (now !== this.tubeSaid) { this.tubeSaid = now; this._send({ cmd: 'tube', now: all.map((q) => q.now) }); }
        if (art !== this.tubeArt) { this.tubeArt = art; this._send({ cmd: 'tube', art: all.map((q) => q.art && { id: q.art.id, px: q.art.px }) }); }
    }

    /* ---------- for the pages (main.js) ---------- */
    view() { return this.E ? this.E.view() : this.v; }
    ahead() { return this.E ? this.E.ahead() : typeof this.v.ahead === 'number' ? this.v.ahead : null; }
    /* drawing the page takes time from the gauges now: only where both run in one program */
    busy() { return !!this.E && this.E.busy(); }
    look(tab, mode) { if (this.E) { this.E.look(tab, mode); return; } if (tab === this.page[0] && mode === this.page[1]) return; this.page = [tab, mode]; this._do('look', [tab, mode]); }
    lockChanged() { if (this.E) this.E.lockChanged(); else this._gate(); }
    tick() { if (this.E) this.E.tick(); else this._gate(); }
    _do(fn, a) {
        if (this.up) { this._send({ cmd: 'do', fn: fn, a: a || [] }); return; }
        // (nobody to do it at the moment: kept, and handed over when the service is there)
        const st = this.o.settings, keep = fn === 'set' ? { [a[0]]: a[1] } : fn === 'use' ? { theme: a[0], on: true } : fn === 'startStop' ? { on: !st.get('on') } : fn === 'agree' ? { agreed: AGREED } : null;
        if (keep) { Object.keys(keep).forEach((k) => st.set(k, keep[k])); st.set(DIRTY, true); this.o.changed(); }
    }
}
/* what may be asked of the engine by name */
const ASKS = ['set', 'startStop', 'use', 'agree', 'warm', 'replay', 'next', 'press', 'release', 'toggleRuler', 'resetPeak', 'look'];
ASKS.filter((n) => n !== 'look').forEach((n) => { Link.prototype[n] = function () { const a = Array.prototype.slice.call(arguments); if (this.E) this.E[n].apply(this.E, a); else this._do(n, a); }; });
module.exports = { Link, ASKS, lines, pack, run };
