// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The car behind the pages: what it says (signals, listened to; the engine unit's values, read: vitals.js) and what the owner may ask of it.
 * The commands are idrive7-apps' Engine Config (MIT, NOTICE): the exhaust flap (controller.js, auto.js), Bootmod3 / MHD (tune.js), xDrive (xdrive.js).
 * Each has its own switch in Settings and all are off until the owner turns them on: off, none of these modules sends anything, not even a read.
 * Demo: everything is made up (demo.js) and all three count as off, so nothing can reach the car. */
const path = require('path');
const Car = require('./car');
const { Controller, REFRESH_KEYS } = require('./controller');
const { AutoFlap, flapFor } = require('./auto');
const { TuneControl } = require('./tune');
const { XDriveControl } = require('./xdrive');
const { XDriveLive } = require('./xdrive_live');
const { rescan } = require('./rescan');
const { Vitals } = require('./vitals');
const { Runs } = require('./runs');
const { Demo } = require('./demo');
const RPM_STALE_MS = 5000, HIST_MS = 200, HIST_N = 180;
const TRACES = ['oil', 'water', 'gear', 'air', 'boost', 'target', 'hp', 'lp', 'ign'];
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);

class Machine {
    constructor(ctx, changed) {
        const { settings, log } = ctx;
        this.ctx = ctx; this.log = log; this.changed = changed || (() => {}); this.ready = false; this.amb = null; this.gearbox = null; this.gearSeen = []; this.page = null; this.shut = false;
        this.peak = { kw: 0, nm: 0 }; this.hist = {}; TRACES.forEach((k) => { this.hist[k] = []; });
        this.demo = settings.get('demo') === true ? new Demo() : null;
        const off = () => !!this.demo || this.shut, get = (k) => (k === 'demo' ? 'off' : k === 'arm' ? (off() ? 'off' : settings.get('flap')) : (k === 'tuner' || k === 'xdrive') && off() ? 'off' : settings.get(k));
        const c = this.c = { signals: ctx.signals, spec: ctx.spec, dataDir: ctx.dataDir, log, settings: { get, set: (k, v) => settings.set(k === 'arm' ? 'flap' : k, v) } };
        const car = this.car = new Car(c, ['rpm', 'temps', 'speed', 'accel', 'gear', 'torque', 'condition']);
        this.rpm = () => { const r = num(car.live.rpm); return r === null || r < 0 || Date.now() - car.lastCar > RPM_STALE_MS ? null : r; };
        this.awake = () => { const d = car.data(), r = this.rpm(); return (r !== null && r > 400) || d.condition >= 7; };
        this.ctl = new Controller(c);
        this.tune = new TuneControl(c, { rpm: this.rpm });
        this.xd = new XDriveControl(c, car);
        this.live = new XDriveLive(c, car);
        this.auto = new AutoFlap({ controller: this.ctl, get, set: c.settings.set, rpm: this.rpm, log, ignitionOn: () => car.data().condition >= 7, onChange: () => { if (ctx.background) ctx.background('flap', this.ctl.armedSetting && ['OPEN', 'CLOSED'].indexOf(this.auto.desired) >= 0); this.changed(); } });
        const repick = this.ctl.repick.bind(this.ctl);
        this.ctl.repick = async () => { const s = await repick(); await this.auto.dmeRead(s.confirmed); return s; };
        this.runs = new Runs(path.join(ctx.dataDir || '.', 'runs.json'), log);
        this.vit = new Vitals({ link: () => this.ctl.link, dme: (ctx.spec.config && ctx.spec.config.dme) || {}, log, awake: this.awake, busy: () => this.ctl.state.busy || this.tune.busy || this.xd.busy || this.xd.reading,
            has: (k) => (k === 'oil' ? num(car.live.oil) !== null : this.gearbox !== null), changed: () => this.changed() });
        if (this.xd) this.xd.linkBusy = () => this.vit.reading;
    }

    async start() {
        const { ctx, log } = this, w = (i, h) => ctx.signals.watch(i, '1', h, log);
        const lost = this.lost = () => this.ctl.armedSetting && !(this.ctl.ident && this.ctl.ident.present);
        this.car.onSample((d, t) => { if (this.demo || d.demo) return; this.runs.speed(num(d.speed), t); const q = this.rpm(), nm = num(d.torque); if (q !== null && nm !== null) { this.peak.nm = Math.max(this.peak.nm, nm); this.peak.kw = Math.max(this.peak.kw, nm * q / 9549); } this.runs.power(this.rpm(), num(d.torque), d.gear, t); this.changed(); });
        w('de.bmw.infotainment.drivingexcitement.FES', { statusFESVehicleDynamicSwitchHMI: (s) => { const p = this.auto.driveMode(s && s.actualValueModeDrivingExperience); if (p) p.then(this.changed); } });
        w('de.bmw.infrastructure.EnvironmentalInformation', { ExteriorTemperature: (v) => { const r = v && v.temperatureExterior; if (typeof r === 'number' && r < 255) this.amb = r * .5 - 40; } });
        // (some cars never fill the gearbox's field: it counts once it changes)
        const live = this.live, split = live.split.bind(live);
        live.split = (v) => { const r = v && v.valueTemperatureTransmissionOil; if (typeof r === 'number' && r < 255) { if (this.gearSeen.indexOf(r) < 0 && this.gearSeen.length < 2) this.gearSeen.push(r); if (this.gearSeen.length > 1) this.gearbox = r - 48; } split(v); };
        await this.ctl.start();
        if (this.ctl.link && this.ctl.link.diag) this.ctl.link.diag.quiet = true;
        await this.tune.start(this.ctl.link); await this.xd.start(this.ctl.link); await live.start();
        const err = (e) => log.error('machine', e);
        if (this.ctl.link) this.ctl.link.onAvailable((on) => this.ctl.refresh().then(() => this.tune.refresh()).then(() => this.xd.refresh()).then(() => (on ? this.auto.linkUp() : null)).then(this.changed).catch(err));
        this.timers = [setInterval(() => { this.auto.tick().catch(err); this.xd.watchIgnition(); }, 250),
            setInterval(rescan({ car: this.car, dmeLost: lost, xdrive: this.xd, controller: this.ctl, log, repaint: this.changed }), 15000), setInterval(() => this._sample(), HIST_MS)];
        this.ready = true;
    }
    stop() { (this.timers || []).forEach(clearInterval); this.vit.stop(); }

    /* a setting changed: the module it belongs to starts over (as Engine Config does) */
    async set(key) {
        if (key === 'demo') { await this.handBack(); this.demo = this.ctx.settings.get('demo') === true ? new Demo() : null; TRACES.forEach((k) => { this.hist[k] = []; }); await this._all(); return; }
        const k = key === 'flap' ? 'arm' : key;
        if (['arm', 'tuner', 'xdrive', 'hold', 'closeLimit', 'driveLink'].indexOf(k) < 0) return;
        if (REFRESH_KEYS.indexOf(k) >= 0 || this.lost()) await this.ctl.refresh(); else if (this.ctl.ident.platform !== this.ctl.platform) await this.ctl.repick();
        if (k === 'tuner') await this.tune.refresh();
        if (k === 'xdrive') await this.xd.refresh();
        await this.auto.settingsChanged(k); this.changed();
    }
    /* before the app stops driving the flap: the car has it again */
    async handBack() { if (!this.demo && this.ctl.armedSetting && this.auto.desired !== 'OEM') await this.auto.press('OEM'); }
    async _all() { await this.ctl.refresh(); await this.tune.refresh(); await this.xd.refresh(); this.changed(); }
    /* BCS's lock closed or opened: closed, a flap held open or closed goes back to the car first, then all three count as off */
    async lock(on) { if (on === this.shut) return; if (on) await this.handBack(); this.shut = on; if (this.ready) await this._all(); }
    /* the page in front, null: none */
    show(page) { this.page = page; this.vit.show(this.demo || this.shut ? null : page); if (page === 'map' && page !== this._was) this.tune.opened(); this._was = page; this.mapAt = 0; }

    _sample() {
        if (!this.page) return;
        const v = this.view();
        if (this.page === 'map' || this.page === 'vitals') { for (const k of TRACES) { const h = this.hist[k]; h.push(num(v[k])); if (h.length > HIST_N) h.shift(); } this.changed(); }
        const now = Date.now();
        if (!this.demo && this.page === 'map' && now - (this.mapAt || 0) > 5000 && !this.vit.reading) { this.mapAt = now; this.tune.readMap().then((c) => c && this.changed()).catch(() => {}); }
        if (!this.demo && this.page === 'xdrive') { const r = this.xd.tick(); if (r) r.then(this.changed, () => {}); }
        const x = this.live.view(); if (x.axle !== null) this.runs.slip(-x.axle, now);
    }

    /* ---------- what the owner asks ---------- */
    flap(k) { if (this.demo) return this.demo.flap(k); return this.auto.press(k); }
    map(n) { return this.demo ? this.demo.map(n) : this.tune.setMap(n); }
    burbles(v) { if (this.demo) { this.demo.burble = v; return null; } this.tune.targetAgg = v; return this.tune.applyBurbles(v === 0); }
    cooling() { if (this.demo) { this.demo.cool = !this.demo.cool; return null; } return this.tune.setCooling(this.tune.cooling !== 'ON'); }
    xdrive() { return this.demo ? this.demo.xdrive() : this.xd.triggerToggle(); }

    /* ---------- what the pages show; null: not known ---------- */
    view() {
        if (this.demo) return this.demo.view();
        const d = this.car.live, st = this.car.data(), rpm = this.rpm(), x = this.live.view(), xv = this.xd.view(), tv = this.tune.view(), cv = this.ctl.view(), V = this.vit, link = !!(this.ctl.link && this.ctl.link.available), limit = this.auto.limit;
        const front = xv.torque ? xv.torque.actual : null, w = x.wheels, oil = num(d.oil) === null ? V.get('oil') : num(d.oil), eff = this.auto.effective(), note = this.auto.note();
        return {
            rpm, speed: num(d.speed), running: rpm !== null && rpm > 400, awake: this.awake(), link,
            oil, water: num(d.coolant), gear: this.gearbox === null ? V.get('egs') : this.gearbox, air: V.get('iat'), amb: this.amb,
            boost: V.get('boostActual'), target: V.get('boostTarget'), hp: V.get('hpfp'), lp: V.get('lpfp'), ign: V.get('timing'), load: V.get('loadActual'), torque: num(d.torque), at: num(st.gear), gearText: st.stage ? (st.stage === 'D' && num(st.gear) > 0 ? 'D' + st.gear : st.stage) : num(st.gear) > 0 ? String(st.gear) : null, kw: rpm !== null && num(d.torque) !== null ? Math.max(0, d.torque) * rpm / 9549 : null, peak: this.peak,
            split: x.rear, front, slip: w ? [w.FL, w.FR, w.RL, w.RR] : null, mis: V.get('mis'), avg: V.get('misAvg'),
            flap: { on: this.ctl.armedSetting, sel: this.auto.selected(), eff: this.ctl.mhdFlap ? this.auto.desired : eff, busy: cv.busy, taken: !!note && note.warn && this.auto.desired === 'CLOSED', lostRpm: this.auto.rpmLost, ok: cv.accepted, err: cv.blocked || (cv.accepted === false),
                found: !!(this.ctl.ident && this.ctl.ident.present), fits: !(this.ctl.ident && this.ctl.ident.present) || !cv.blocked, mhd: this.ctl.mhdFlap, limit, next: this.auto.nextAt ? Math.max(0, Math.ceil((this.auto.nextAt - Date.now()) / 1000)) : null, drive: this.auto.drive !== null && flapFor(this.auto.drive) !== null },
            tune: { on: tv.armed, kind: tv.tuner, map: tv.map, sure: tv.mapConfirmed, maps: tv.info && tv.info.maps ? tv.info.maps : null, name: tv.info && tv.info.name ? tv.info.name : null, rom: this.tune.verified ? this.tune.bm3.rom : null, cool: tv.cooling === 'ON', burble: tv.burbles === null || tv.burbles === 'custom' ? null : tv.burbles === 'off' ? 0 : Number(tv.burbles), busy: tv.busy, note: tv.note, bad: tv.noteType === 'warn' },
            xd: { on: xv.enabled, mode: xv.mode, checks: xv.enabled ? xv.checks : null, stop: xv.blocker, busy: xv.busy, note: xv.note, bad: xv.noteType === 'warn', back: xv.onAvailable, seen: x.seen },
            runs: this.runs,
        };
    }
}
module.exports = { Machine, TRACES, HIST_N };
