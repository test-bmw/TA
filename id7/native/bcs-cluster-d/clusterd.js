// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * bcs-cluster-d: BCS Cluster's gauges as a service of the car's own (1.39.0), so that they are there with the first services of the head unit and not with its last apps.
 *
 * It runs BCS Cluster's engine (app/engine.js and what that needs, packed from apps/bcs_cluster_theme: the very same files) from the start of the head unit on: it listens to the car, and draws the
 * cluster and the head-up display through bcs-nav-render. The app is its control panel: apps/bcs_cluster_theme/link.js, over /run/bcs-cluster-d/ctl.sock (0660, group tm_oap_app), one JSON a line:
 *   from the app   hello {version, lang, page, vals}   gate {open, lic}   do {fn, a}   feed {iface, inst, f, v}   tube {now | art}   ping
 *   to the app     hello {proto, version, up, seeded}   vals {vals}   view {v, kick}   need {list}   tube {on}   pong
 *
 * It only listens to the car and never sends. Nothing is drawn:
 *   - before the app has said once that BCS has opened this car, and that the license runs; what it said last holds (state/gate.json, state/license.json). The license runs out here too, by the car's clock;
 *   - NO_APP_MS after a start without the app: it is removed, or an older one that draws by itself. Once the car stands, and at the next starts too, until the app is there again;
 *   - after CRASHES starts in a row that did not last ALIVE_MS, until the app is there: BMW's own cluster is never kept away by a program that keeps falling over.
 */
const fs = require('fs'), net = require('net'), path = require('path');
const env = process.env, APP = env.BCS_CLUSTER_APP || path.join(__dirname, 'app');
const { engine } = require(APP + '/engine'), { License } = require(APP + '/license'), { Tubes } = require(APP + '/tube_now'), { lines, pack, run, ASKS } = require(APP + '/link');
const { signalsOf, catalogue } = require('./signals');

const O = {
    sock: env.BCS_CLUSTER_D_SOCK || '/run/bcs-cluster-d/ctl.sock', group: env.BCS_CLUSTER_D_GROUP || 'tm_oap_app', state: env.BCS_CLUSTER_D_STATE || '/var/opt/bcs-cluster-d/state',
    someip: env.BCS_SOMEIP || '/usr/lib/someip.node', ifaces: env.BCS_IFACES || '/etc/oap/someip/someip-interfaces.json', schema: env.BCS_SCHEMA || APP + '/someip_schema',
    noAppMs: Number(env.BCS_NO_APP_MS) || 300000, aliveMs: Number(env.BCS_ALIVE_MS) || 20000, needMs: Number(env.BCS_NEED_MS) || 5000,
};
const PROTO = 1, CRASHES = 3, VIEW_MS = 1000, SOON_MS = 30, FULL = 6 * 1048576, NEED_MS = 5000;
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'component.json'), 'utf8')).version; } catch (e) { return '?'; } })();
const text = (a) => (a && a.stack) || (typeof a === 'object' ? JSON.stringify(a) : String(a));
const log = {}; ['info', 'warn', 'error'].forEach((k) => { log[k] = function () { console.log((k === 'info' ? '' : k.toUpperCase() + ' ') + Array.prototype.map.call(arguments, text).join(' ')); }; });

const F = (n) => path.join(O.state, n);
const read = (n) => { try { const j = JSON.parse(fs.readFileSync(F(n), 'utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null; } };
/* whole or not at all; sync: on the flash before it counts */
function write(n, o, sync) { try { const fd = fs.openSync(F(n + '.tmp'), 'w'); try { fs.writeSync(fd, JSON.stringify(o)); if (sync) fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(F(n + '.tmp'), F(n)); return true; } catch (e) { log.warn('state ' + n + ': ' + e.message); return false; } }

/* the settings, as the app's own are (kit/runtime/mgu.js Settings): the engine reads and sets them; every change goes to the app and, a moment later in one go, to the flash */
class Settings {
    constructor(changed) { const j = read('settings.json'); this.values = j || {}; this.seeded = !!j; this.changed = changed; this.timer = null; }
    get(k) { return this.values[k]; }
    set(k, v) { this.values[k] = v; this.keep(); this.changed(); }
    all(o) { this.values = {}; Object.keys(o).forEach((k) => { if (k !== 'svc_dirty') this.values[k] = o[k]; }); this.seeded = true; this.save(); this.changed(); }
    keep() { if (!this.timer) this.timer = setTimeout(() => this.save(), 300); }
    save() { clearTimeout(this.timer); this.timer = null; if (this.seeded) write('settings.json', this.values); }
}

/* BCS TUBE's words from the app (link.js _tube), in the shape feeds.js knows */
class TubeIn extends Tubes {
    constructor(want) { super(); this.want = want; this.asked = false; }
    poll() { if (!this.asked) { this.asked = true; this.want(true); } }
    drop() { this.all.forEach((q) => { q.now = q.art = null; }); if (this.asked) { this.asked = false; this.want(false); } }
    take(m) { this.all.forEach((q, i) => { if (m.now) q.now = m.now[i] || null; if (m.art) q.art = m.art[i] || null; }); }
}

class Service {
    constructor(someip, cat) {
        this.cat = cat;
        this.born = run(); this.peer = null; this.met = false; this.lang = ''; this.said = ''; this.soon = null; this.kicked = false;
        const g = read('gate.json') || {}; this.open = g.open === true; this.noApp = g.noApp === true;
        const n = (read('starts.json') || {}).n || 0; this.crashed = n >= CRASHES; write('starts.json', { n: n + 1 });
        if (this.crashed) log.warn(n + ' starts in a row did not last: nothing is drawn until the app is there');
        this.settings = new Settings(() => { this.valsDue = true; this.view(false); });
        this.lic = new License({ dir: O.state, log: log, clock: () => (this.E && this.E.ahead() !== null ? Date.now() + this.E.ahead() : null) });
        // (the six months begin in the app alone, not here)
        const tick = this.lic.tick.bind(this.lic); this.lic.tick = () => { if (this.lic.s.end) tick(); };
        this.sig = signalsOf(someip, cat, (m) => log.info('car: ' + m));
        this.tubes = new TubeIn((on) => this.send({ ev: 'tube', on: on }));
        this.E = engine({ settings: this.settings, log: log, dir: O.state, signals: this.sig, hmiLanguage: () => this.lang || this.settings.get('car_lang') || '', lock: { locked: () => !this.open }, lic: this.lic,
            hold: () => (this.noApp ? 'Waiting for the BCS Cluster app' : this.crashed ? 'Paused: the cluster service kept stopping' : ''), tubes: this.tubes, started: 'service started', kick: () => this.view(true), touch: () => this.view(false) });
    }

    start() {
        this.listen();
        const s = this.settings, id = s.get('theme'); log.info('bcs-cluster-d ' + VERSION + ' started, head unit up ' + Math.round(require('os').uptime()) + ' s, ' + (this.open ? 'open' : 'not opened yet') + (s.seeded ? ', theme ' + id + (s.get('on') ? '' : ', stopped') : ', no settings yet'));
        this.E.start(); this.cat.done();
        setTimeout(() => { write('starts.json', { n: 0 }); log.info('running, ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB'); }, O.aliveMs);
        setInterval(() => this.need(), NEED_MS);
        setInterval(() => this.push(), VIEW_MS);
        const alone = setInterval(() => { if (this.met) { clearInterval(alone); return; } if (run() - this.born < O.noAppMs || this.E.moving()) return; clearInterval(alone); this.noApp = true; this.keepGate(); log.warn('no app since the start: BMW\'s own'); this.E.tick(); }, 1000);
    }
    stop() { this.settings.save(); this.E.close(); if (this.server) this.server.close(); }

    listen() {
        try { fs.unlinkSync(O.sock); } catch (e) { /* none */ }
        this.server = net.createServer((c) => this.client(c));
        this.server.on('error', (e) => { log.error('ctl.sock: ' + e.message); process.exit(1); });
        this.server.listen(O.sock, () => {
            try {
                const l = fs.readFileSync('/etc/group', 'utf8').split('\n').find((q) => q.split(':')[0] === O.group);
                if (l) fs.chownSync(O.sock, process.getuid(), Number(l.split(':')[2]));
                fs.chmodSync(O.sock, 0o660);
            } catch (e) { log.warn('ctl.sock: ' + e.message); }
        });
    }
    /* one app at a time: a newer one takes the older one's place */
    client(c) {
        c.on('error', () => {});
        const old = this.peer; this.peer = c; this.ready = false; if (old) old.destroy();
        c.on('close', () => { if (this.peer !== c) return; this.peer = null; this.ready = false; this.E.release(); this.E.look('theme', 'main'); log.info('the app is gone'); });
        lines(c, (m) => { if (this.peer === c) try { this.hear(m); } catch (e) { log.error(e); } });
        this.send({ ev: 'hello', proto: PROTO, version: VERSION, up: Math.round(run() - this.born), seeded: this.settings.seeded });
    }
    send(m) {
        const c = this.peer; if (!c) return;
        // (an app the head unit has frozen reads nothing: it is let go before what waits for it fills the memory)
        if ((c.writableLength === undefined ? c.bufferSize : c.writableLength) > FULL) { c.destroy(); return; }
        c.write(JSON.stringify(m, pack) + '\n');
    }
    hear(m) {
        const E = this.E;
        if (m.cmd === 'ping') this.send({ ev: 'pong' });
        else if (m.cmd === 'gate') {
            const l = m.lic || {}, s = this.lic.s, was = this.open;
            this.open = m.open === true;
            s.by = l.by === 'bcs' ? 'bcs' : 'car'; s.end = Number(l.end) || 0; s.off = l.off === true; s.seen = Math.max(Number(l.seen) || 0, l.by === 'bcs' ? 0 : s.seen); this.lic.code = String(l.code || ''); this.lic.vin = String(l.vin || ''); this.lic._keep();
            this.keepGate(); if (was !== this.open) { log.info(this.open ? 'opened' : 'locked'); E.lockChanged(); } E.licenseChanged();
        } else if (m.cmd === 'hello') {
            this.met = this.ready = true; log.info('the app is there: ' + m.version);
            if (m.lang && m.lang !== this.settings.get('car_lang')) this.settings.set('car_lang', String(m.lang));
            this.lang = String(m.lang || '');
            if (Array.isArray(m.page)) E.look(m.page[0], m.page[1]);
            if (m.vals && typeof m.vals === 'object') { const v = Object.assign({}, m.vals); if (this.lang) v.car_lang = this.lang; this.settings.all(v); }
            if (this.noApp || this.crashed) { this.noApp = this.crashed = false; this.keepGate(); }
            if (m.vals) E.reload(); else E.tick();
            this.said = ''; this.valsDue = true; this.push(); if (this.tubes.asked) this.send({ ev: 'tube', on: true });
            this.needSaid = ''; this.need();
        } else if (m.cmd === 'do') { if (ASKS.indexOf(m.fn) >= 0) { E[m.fn].apply(E, Array.isArray(m.a) ? m.a : []); this.view(m.fn !== 'look'); } } else if (m.cmd === 'feed') this.sig.feed(m.iface, m.inst, m.f, m.v); else if (m.cmd === 'tube') this.tubes.take(m);
    }
    keepGate() { const j = JSON.stringify([this.open, this.noApp]); if (j === this.gateKept) return; this.gateKept = j; write('gate.json', { open: this.open, noApp: this.noApp }, true); }

    /* what the car has not told us in its first seconds is asked of the app, which it does tell; whatever comes here itself after all is taken off that list again */
    need() {
        if (!this.ready || run() - this.born < O.needMs) return;
        const l = this.sig.missing(), j = JSON.stringify(l); if (j === this.needSaid) return;
        this.needSaid = j; const t = this.sig.said(); log.info('the car says ' + t.yes.length + ' signals here' + (t.no.length ? ', not (yet): ' + t.no.join(' ') : '')); this.send({ ev: 'need', list: l });
    }

    /* the pages' values: at once after a tap, else within a moment; the same ones are not said twice */
    view(kick) { this.kicked = this.kicked || kick; if (!this.soon && this.ready) this.soon = setTimeout(() => { this.soon = null; this.push(); }, SOON_MS); }
    push() {
        if (!this.ready) return;
        const kick = this.kicked; this.kicked = false;
        if (this.valsDue) { this.valsDue = false; this.send({ ev: 'vals', vals: this.settings.values }); }
        const v = this.E.view(); v.ahead = this.E.ahead(); const j = JSON.stringify(v, pack);
        if (j !== this.said || kick) { this.said = j; if (this.peer) this.peer.write('{"ev":"view","kick":' + kick + ',"v":' + j + '}\n'); }
    }
}

if (require.main === module) {
    process.on('uncaughtException', (e) => { log.error('uncaught', e); process.exit(1); });
    let sig = null;
    try { sig = [require(O.someip), catalogue(O.ifaces, require(O.schema), F('interfaces.json'), VERSION, (m) => log.info(m))]; } catch (e) { log.error('the car\'s signals cannot be read here', e); process.exit(1); }
    const s = new Service(sig[0], sig[1]);
    // (told to stop: ours goes from the cluster and the HUD first)
    ['SIGTERM', 'SIGINT'].forEach((n) => process.on(n, () => { write('starts.json', { n: 0 }); s.stop(); setTimeout(() => process.exit(0), 150); }));
    s.start();
}
module.exports = { Service, O };
