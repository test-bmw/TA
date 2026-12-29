// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Engine, the built app (dist/bcs_engine) against a made-up car: what it asks the control units and what it changes there, byte for byte.
 *   python3 kit/tools/build.py bcs_engine && node kit/tools/test_engine.js        (also with the car's Node 8.16.2) */
const assert = require('assert'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const stage = path.join(__dirname, '..', '..', 'dist', 'bcs_engine'), js = path.join(stage, 'source', 'javascript');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-')), F = (n) => path.join(dir, n), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
Object.assign(process.env, { MGU_RENDERD_FILE: F('stream.bin'), BCS_UPDATER_SOCK: F('u.sock'), BCS_LOCK_AGAIN: '0', BCS_THEME_DIR: F('shm') });
fs.mkdirSync(F('shm'));
const until = async (fn, ms, what) => { const e = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(10); } };
const hex = (b) => Array.from(b).map((x) => (x < 16 ? '0' : '') + x.toString(16).toUpperCase()).join(' ');

/* ---------- the car ---------- */
const sent = [], subs = {}, car = { map: 1, lmv: 1, torque: 60, flapOk: true, mhd: true, up: true };
let onReply = null;
const u16 = (v) => [v >> 8 & 255, v & 255];
function unit(to, sid, d) {
    const h = hex(d), yes = (b) => [sid + 0x40].concat(d.slice(0, sid === 0x2F ? 3 : sid === 0x22 || sid === 0x2E ? 2 : 1), b || []), no = (n) => [0x7F, sid, n || 0x31];
    if (to === 0x12) {
        if (sid === 0x22) {
            if (h === 'F1 50') return yes([0x0F, 0x24, 0x10]); if (h === 'F1 90') return yes(Array.from(Buffer.from('WBA00000000000001')));
            if (h === 'F1 01') return yes(new Array(17).fill(0).concat([8, 0, 0, 0x5C, 0x64, 1, 2, 3], [0x0D, 0, 0, 1, 2, 3, 4, 5]));
            if (h === '62 FD' || h === '64 FD') return yes([0, 0]); if (h === '58 0B') return yes(u16(Math.round(190 * 256))); if (h === '4A B0') return yes(u16(Math.round(200 * 256)));
            if (h === 'F4 33') return yes([100]); if (h === 'F4 0F') return yes([80]); if (h === 'F4 23') return yes(u16(2000)); if (h === '58 13') return yes([100]);
            return no();
        }
        if (sid === 0x01) return h === '0E' ? [0x41, 0x0E, 156] : [0x7F, 1, 0x12];
        if (sid === 0x06) { const m = d[0]; if (m === 0xA0) return [0x46, 0xA0, 0x7E, 0, 0, 0]; if (m >= 0xA2 && m <= 0xA7) return [0x46, m, 0x0B, 0x24].concat(u16(1), [0, 0, 255, 255], [m, 0x0C, 0x24], u16(m === 0xA4 ? 7 : 0), [0, 0, 255, 255]); return [0x7F, 6, 0x12]; }
        if (sid === 0x23 && car.mhd) return [0x63, h.indexOf('24 B0 00 60 FD') === 0 ? car.map : 0];
        if (sid === 0x31) return no();
        if (sid === 0x2F) { if (d[0] === 0x60 && d[1] === 0xFD) return car.flapOk ? yes(d.slice(3)) : no(0x22); if (car.mhd && d[0] === 1) { car.map = d[1]; return [0x6F].concat(d); } if (car.mhd && (d[0] === 2 || d[0] === 3)) return [0x6F].concat(d); return no(); }
    }
    if (to === 0x29) { if (h === 'F1 50') return yes([0x0F, 0x1C, 0xE0]); if (h === 'DB E1' && sid === 0x22) return yes([car.lmv]); if (sid === 0x2E && d[0] === 0xDB && d[1] === 0xE1) { car.lmv = d[2]; return [0x6E, 0xDB, 0xE1]; } return no(); }
    if (to === 0x19) { if (h === 'DB 32') return yes(u16(car.lmv ? 200 : 0).concat([0, 0], u16(car.lmv ? 200 : 0), car.lmv ? [0, 0] : [0xFF, 0xFF])); return no(); }
    if (to === 0x18) return h === '60 00' ? yes([125]) : no();
    return null;
}
const signals = {
    watch: async (iface, inst, h) => { (subs[iface] = subs[iface] || []).push(h); return { iface, available: true }; },
    proxy: async (i) => ({ i }), onAvailable: async (p, fn) => { fn(true); }, set: async () => { throw new Error('nothing is set'); },
    on: async (p, n, fn) => { onReply = fn; },
    call: async (p, m, a) => { const d = Array.from(a.udsData); sent.push({ to: a.targetAddress, sid: a.serviceID, d, h: hex([a.serviceID].concat(d)) }); const r = unit(a.targetAddress, a.serviceID, d); if (r) setTimeout(() => onReply({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a.targetAddress, 0, 0].concat(r)), errorCode: 'NO_ERROR' }), 2); return 'NO_ERROR'; },
};
const say = (i, f, v) => (subs[i] || []).forEach((h) => h[f] && h[f](v));
const CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', VI = 'de.bmw.infrastructure.VehicleInformation', VC = 'de.bmw.infrastructure.VehicleCondition', FES = 'de.bmw.infotainment.drivingexcitement.FES';
const state = { rpm: 0, speed: 0, cond: 7, stage: 'P' };
const tell = () => { say(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: state.rpm * 4 }); say(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: state.speed * 64 }); say(VC, 'VehicleCondition', { statusConditionVehicle: state.cond }); say(VI, 'statusGearboxDrive', { statusActualGearDrive: 'N_OR_P', statusActualStageDrive: state.stage }); say(CDS, 'statusEngineTemperature', { temperatureEngineDrive: 139, temperatureEngineOilDrive: 145 }); };
const READS = [0x22, 0x01, 0x06, 0x23], writes = () => sent.filter((s) => READS.indexOf(s.sid) < 0 && !(s.sid === 0x31 && s.d[0] === 1 && s.d[1] === 2 && s.d[2] === 5));   // (31 01 02 05: MHD's tune name, read)

(async () => {
    const STORE = { id: 'bcs_store', source: 'pub', installed: '3.6.4' }, base = require(path.join(js, 'store_lock')).FEED_BASE, conns = [];
    let now = null; const st = (locked) => ({ type: 'state', sources: [{ id: 'pub', type: 'github', label: 'coffeexcoding-MY/T', status: 'ok' }, { id: 'f', type: 'https', label: base + '?id=a&v=3', status: 'ok' }], components: [STORE].concat(locked ? [{ id: 'bcs-remote-lock', source: 'f' }] : []) });
    const srv = net.createServer((c) => { conns.push(c); c.on('error', () => {}); if (now) c.write(JSON.stringify(now) + '\n'); }); now = st(true); await new Promise((r) => srv.listen(F('u.sock'), r));
    const lockSay = (l) => { now = st(l); conns.forEach((c) => { try { c.write(JSON.stringify(now) + '\n'); } catch (e) { /* gone */ } }); };

    const { headUnit } = require('./hu-stub');
    const hu = headUnit(stage, { dataDir: dir, image: () => Promise.resolve(), log: { info() {}, warn(m) { if (process.env.V) console.log(m); }, debug() {}, error(m, e) { console.error(m, e); process.exit(1); } } }), disp = hu.display;
    let visible = false, quick = false; const seen = []; hu.ui.isVisible = (n) => visible && n === 'VIEW'; hu.ui.onVisible = (fn) => seen.push(fn);
    hu.ctx.signals = signals; if (!hu.ctx.onTouch) hu.ctx.onTouch = (fn) => { disp.onTouch = fn; };
    const { Recorder, imageById } = require(path.join(js, 'kit', 'record')), strs = [], text = Recorder.prototype.text; Recorder.prototype.text = function (s) { strs.push(String(s)); return text.apply(this, arguments); };
    const { StoreLock } = require(path.join(js, 'store_lock')), begin = StoreLock.prototype.start; let theLock = null; StoreLock.prototype.start = function () { theLock = this; return begin.apply(this, arguments); };
    disp.gpu.touch = true; hu.start(); disp._place();
    const show = (v) => { visible = v; seen.forEach((fn) => fn('VIEW', v)); disp._syncVisible(); };
    const frame = async () => { await sleep(32); strs.length = 0; await hu.loopFn(); }, key = (k) => (disp.pageTargets || []).find((t) => t.key === k), keys = () => (disp.pageTargets || []).map((t) => t.key);
    const page = async (re, what) => { const e = Date.now() + 6000; for (;;) { await frame(); if (re.test(strs.join(' | '))) return strs.join(' | '); if (Date.now() > e) throw new Error((what || re) + ': ' + strs.join(' | ')); } };
    const press = async (k) => { const e = Date.now() + 4000; while (!key(k)) { await frame(); if (Date.now() > e) throw new Error('no ' + k + ': ' + keys()); } key(k).run(); await frame(); };
    /* page by page with a finger, as in the car: pulled up is further down */
    let at = 0; const TITLE = [/Engine speed/, /Exhaust flap/, /Engine map/, /xDrive/, /Vitals|Outside/, /10 drives/, /Quarter mile/, /Settings/];
    const pull = async (d) => { const x = 700, y = d > 0 ? 420 : 160; disp._touch(1, x, y); for (let i = 1; i <= 5; i++) { disp._touch(2, x, y - d * i * 45); if (!quick) await frame(); } disp._touch(3, x, y - d * 225); at += d; };
    const goTo = async (n) => { while (at !== n) { await pull(Math.sign(n - at)); await frame(); } const e = Date.now() + 5000; for (let i = 0; i < (quick ? 21 : 25); i++) await frame(); while (!TITLE[n].test(strs.join('|'))) { await frame(); if (Date.now() > e) throw new Error('page ' + n + ': ' + strs.join(' | ')); } };

    /* hidden, then locked: nothing asked, nothing to press */
    tell(); const beat = setInterval(tell, 200); await sleep(400);
    assert.deepStrictEqual(sent, [], 'hidden: nothing is asked of the car');
    show(true); await page(/Locked by BCS/i, 'the lock page'); assert.deepStrictEqual(keys(), ['lock:logo']); await sleep(300); assert.deepStrictEqual(sent, []);
    lockSay(false); await page(/Before you start/, 'the first use'); assert.ok(key('agree')); await sleep(300); assert.deepStrictEqual(sent, [], 'before the owner agreed: nothing');
    await press('agree'); await page(/Exhaust/); console.log('ok   hidden, locked or not agreed: the car is asked nothing');

    /* everything off: readings only */
    state.rpm = 850; state.cond = 10; for (const n of [2, 4, 5, 6, 3, 1, 7]) { await goTo(n); }
    assert.ok(sent.length > 10); assert.deepStrictEqual(writes(), [], 'all switches off: only readings'); assert.ok(sent.every((s) => [0x12, 0x18, 0x13].indexOf(s.to) >= 0));
    await goTo(5); await page(/Cylinder 3/, 'misfires of cylinder 3'); await goTo(4); const t = await page(/40/, 'intake air'); assert.ok(/97/.test(t) && /91/.test(t), t);
    await goTo(2); await page(/0\.90/, 'boost: 190 kPa less 100 kPa outside'); await page(/1\.00/, 'its target');
    show(false); await sleep(400); const n0 = sent.length; await sleep(700); assert.strictEqual(sent.length, n0, 'hidden again: nothing more'); show(true); console.log('ok   all three switches off: readings only, and only of the page in front');

    /* the flap: two presses to allow it, then BMW's own command */
    await goTo(7); await press('set:flap'); assert.strictEqual(hu.settings.get('flap'), undefined, 'one press is not enough'); await press('set:flap'); assert.strictEqual(hu.settings.get('flap'), 'on');
    await goTo(1); assert.deepStrictEqual(writes(), [], 'allowed: still nothing until a choice');
    state.rpm = 2000; tell(); await press('flap:OPEN'); await until(() => writes().length === 1, 3000, 'open'); assert.strictEqual(writes()[0].h, '2F 60 FD 03 03 E8'); await page(/Accepted/);
    await press('flap:CLOSED'); await until(() => writes().length === 2, 3000, 'close'); assert.strictEqual(writes()[1].h, '2F 60 FD 03 23 28');
    state.rpm = 4600; tell(); await until(() => writes().length === 3, 3000, 'over 4,000 rpm'); assert.strictEqual(writes()[2].h, '2F 60 FD 00', 'the car has the flap again'); await page(/The car has it/);
    state.rpm = 3000; tell(); await until(() => writes().length === 4, 3000, 'closed again'); assert.strictEqual(writes()[3].h, '2F 60 FD 03 23 28');
    await goTo(7); await press('set:flap'); await until(() => writes().length === 5, 3000, 'switched off'); assert.strictEqual(writes()[4].h, '2F 60 FD 00', 'switched off: handed back first'); await until(() => hu.settings.get('flap') === 'off', 2000, 'off');
    console.log('ok   the flap: two presses to allow, open, closed, back to the car over 4,000 rpm and when switched off');

    /* MHD's map */
    sent.length = 0; await goTo(2); await press('tuner:mhd'); assert.strictEqual(hu.settings.get('tuner'), undefined); await press('tuner:mhd'); assert.strictEqual(hu.settings.get('tuner'), 'mhd');
    await page(/Map 2 active/, 'the map is read back'); assert.deepStrictEqual(writes(), []); await press('map:3'); await until(() => writes().length === 1, 3000, 'map 3'); assert.strictEqual(writes()[0].h, '2F 01 02'); await page(/Map 3/);
    state.rpm = 0; tell(); await sleep(300); await press('cooling'); await sleep(200); assert.strictEqual(writes().length, 1, 'max cooling waits for the engine'); state.rpm = 900; tell(); await sleep(250); await until(() => !/One moment/.test(strs.join()), 1, 'x').catch(() => {}); await frame(); await press('cooling'); await until(() => writes().length === 2, 3000, 'cooling'); assert.strictEqual(writes()[1].h, '2F 03 01');
    await goTo(7); await press('set:tuner'); assert.strictEqual(hu.settings.get('tuner'), 'off'); console.log('ok   MHD: the map is read, changed with one press, max cooling only with the engine running');

    /* xDrive: never on the move, never with the engine running, held 1.5 s */
    sent.length = 0; await goTo(7); await press('set:xdrive'); await press('set:xdrive'); assert.strictEqual(hu.settings.get('xdrive'), 'on'); state.rpm = 900; tell(); await goTo(3); assert.ok(!key('xdrive'), 'engine running: no button'); await page(/engine off/i);
    state.rpm = 0; state.cond = 7; state.speed = 5; tell(); await sleep(300); await frame(); assert.ok(!key('xdrive'), 'moving: no button');
    state.speed = 0; tell(); await until(() => true, 1); { const e = Date.now() + 8000; while (!key('xdrive')) { await frame(); if (Date.now() > e) throw new Error('no xDrive button: ' + strs.join(' | ')); } }
    key('xdrive').hold(true); await sleep(500); await frame(); key('xdrive').hold(false); await sleep(1500); assert.deepStrictEqual(writes(), [], 'let go early: nothing');
    await frame(); key('xdrive').hold(true); await until(() => writes().length === 1, 4000, 'held'); assert.strictEqual(writes()[0].to, 0x29); assert.strictEqual(writes()[0].h, '2E DB E1 00'); await page(/Rear-wheel/);
    await goTo(7); await press('set:xdrive'); console.log('ok   xDrive: only standing with the engine off, held for 1.5 s, one command');

    /* demo: the switches move, the car hears nothing */
    hu.settings.set('flap', 'on'); hu.settings.set('tuner', 'mhd'); hu.settings.set('xdrive', 'on'); await sleep(500); await goTo(7); await press('set:demo'); await sleep(400); sent.length = 0;
    for (const n of [1, 2, 3, 4, 5, 6]) { await goTo(n); if (n === 1) await press('flap:CLOSED'); if (n === 2) await press('map:4'); } await sleep(600); assert.deepStrictEqual(sent, [], 'demo: not even a reading');
    console.log('ok   demo: nothing is asked or sent');

    /* the looks: every page in every one, the pictures within the renderer's limits, every place to press on the screen */
    const { T } = require(path.join(js, 'themes')); let most = 0; quick = true;
    const count = () => { let b = 0, n = 0; imageById.forEach((im, id) => { b += im.w * im.h * 4; n++; assert.ok(im.w <= 1024 && im.h <= 1024, 'picture ' + id); }); most = Math.max(most, b); assert.ok(b <= 32 * 1048576 && n <= 64, b + ' bytes in ' + n + ' pictures'); };
    for (const th of Object.keys(T)) { hu.settings.set('theme', th); for (const n of [1, 5, 3, 2, 4, 6, 7]) { await goTo(n); count(); const k = keys(); assert.strictEqual(new Set(k).size, k.length, 'a key twice: ' + k); disp.pageTargets.forEach((q) => assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= 1600 && q.y + q.h <= 601, th + ' ' + n + ' ' + q.key + ' off the screen')); } }
    console.log('ok   ' + Object.keys(T).length + ' looks x 8 pages, at most ' + (most / 1048576).toFixed(1) + ' MiB of pictures');
    quick = false;

    /* scrolling: a short pull falls back, a pull from a button presses nothing, never past the ends; the knob turns the pages, back goes Home */
    await goTo(0); disp._touch(1, 700, 300); disp._touch(2, 700, 270); disp._touch(2, 700, 250); await sleep(60); disp._touch(2, 700, 249); disp._touch(2, 700, 249); disp._touch(2, 700, 249); disp._touch(3, 700, 249); for (let i = 0; i < 20; i++) await frame(); assert.ok(key('to:1'), 'a short pull: still Home');
    { const q = key('to:1'), x = q.x + 20, y = q.y + 60; disp._touch(1, x, y); disp._touch(2, x, y - 60); disp._touch(2, x, y - 20); disp._touch(2, x, y); disp._touch(3, x, y); for (let i = 0; i < 20; i++) await frame(); assert.ok(key('to:1'), 'a pull that began on a tile does not press it'); }
    await pull(-1); at = 0; for (let i = 0; i < 25; i++) await frame(); assert.ok(key('to:1'), 'nothing over Home'); await goTo(7); await pull(1); at = 7; for (let i = 0; i < 25; i++) await frame(); assert.ok(key('set:demo'), 'nothing under Settings');
    disp.onScroll(-70); disp.onScroll(-70); at = 5; for (let i = 0; i < 30; i++) await frame(); assert.ok(TITLE[5].test(strs.join('|')), 'the knob: two pages up'); await press('back'); at = 0; for (let i = 0; i < 40; i++) await frame(); assert.ok(key('to:1'), 'back: Home'); console.log('ok   scrolling with the finger and the knob');

    /* the bar at the foot: every page by a tap, from every page; a pull that begins on it scrolls; it is over what slides under it */
    const tapAt = async (k) => { const q = key(k); assert.ok(q, k); disp._touch(1, q.x + q.w / 2, q.y + q.h / 2); disp._touch(3, q.x + q.w / 2, q.y + q.h / 2); };
    for (const n of [7, 1, 6, 2, 5, 3, 4, 0]) { await tapAt('page:' + n); at = n; for (let i = 0; i < 34; i++) await frame(); assert.ok(TITLE[n].test(strs.join('|')), 'the bar: page ' + n + ': ' + strs.join('|')); }
    { const q = key('page:0'); assert.ok(q.w >= 150 && q.h >= 60, 'large enough to press: ' + q.w + 'x' + q.h); for (const t of disp.pageTargets) { const f = disp.pageTargets.find((r) => q.x + 40 >= r.x && q.x + 40 < r.x + r.w && q.y + 30 >= r.y && q.y + 30 < r.y + r.h); assert.strictEqual(f.key, 'page:0'); } }
    { const q = key('page:3'), x = q.x + 60, y = q.y + 30; disp._touch(1, x, y); for (let i = 1; i <= 5; i++) disp._touch(2, x, y - i * 45); disp._touch(3, x, y - 225); at = 1; for (let i = 0; i < 34; i++) await frame(); assert.ok(TITLE[1].test(strs.join('|')), 'a pull from the bar: the next page'); } console.log('ok   the bar: every page by a tap, a pull from it scrolls');

    /* one theme with BCS Cluster */
    const { ThemeLink } = require(path.join(js, 'theme_link')), CL = ['msport', 'mroad', 'black_unit_01', 'pocket_racer', 'anya', 'id7_m', 'neon_coast'], own = () => JSON.parse(fs.readFileSync(F('shm/bcs-theme-engine-' + process.getuid() + '.json'), 'utf8')), th = () => hu.settings.get('theme');
    await goTo(7); await page(/BCS Engine only/, 'alone'); await press('theme:mroad'); assert.strictEqual(th(), 'mroad'); assert.strictEqual(own().theme, 'mroad');
    fs.writeFileSync(F('shm/bcs-theme-cluster-1.json'), 'not json'); fs.writeFileSync(F('shm/bcs-theme-cluster-2.json'), '{"theme":"anya","at":1e300}'); fs.symlinkSync('/etc/passwd', F('shm/bcs-theme-cluster-3.json')); await sleep(1100); await page(/BCS Engine only/, 'broken files: alone'); assert.strictEqual(th(), 'mroad');
    ['1', '2', '3'].forEach((n) => fs.unlinkSync(F('shm/bcs-theme-cluster-' + n + '.json')));
    const cl = new ThemeLink('cluster', (id) => CL.indexOf(id) >= 0, F('shm')); cl.start('msport'); await sleep(1100); await page(/Linked with BCS Cluster/); assert.strictEqual(th(), 'mroad', 'the engine\'s choice is the later one'); assert.strictEqual(cl.poll(), 'mroad'); cl.take('mroad'); assert.strictEqual(cl.poll(), null);
    await sleep(5); cl.choose('anya'); await until(() => th() === 'anya' || (frame(), false), 3000, 'the cluster\'s choice'); await frame(); assert.strictEqual(own().at, cl.at); assert.strictEqual(cl.poll(), null, 'no ping-pong');
    await press('theme:id7_m'); assert.strictEqual(cl.poll(), 'id7_m'); cl.take('id7_m'); await press('theme:bcs'); assert.strictEqual(cl.poll(), null, 'Default: the cluster has none and keeps its own'); await sleep(1200); await frame(); assert.strictEqual(th(), 'bcs'); cl.choose('black_unit_01'); await until(() => th() === 'black_unit_01' || (frame(), false), 3000, 'the cluster again');
    { const e = new ThemeLink('engine', () => true, F('shm')), z = new ThemeLink('engine', () => true, F('nowhere')); e.start('bcs'); assert.strictEqual(e.poll(), 'black_unit_01', 'first start: the cluster\'s'); z.start('bcs'); z.choose('anya'); assert.strictEqual(z.poll(), null, 'no folder: alone'); }
    fs.unlinkSync(cl.file); await sleep(1100); await page(/BCS Engine only/, 'removed: alone again'); assert.strictEqual(th(), 'black_unit_01'); console.log('ok   one theme with BCS Cluster, both ways; alone without a word');

    /* locked while the flap is held: the car gets it back */
    await press('set:demo'); await sleep(400); hu.settings.set('tuner', 'off'); await sleep(300); state.rpm = 2000; state.cond = 10; tell(); await goTo(1); sent.length = 0; await press('flap:OPEN'); await until(() => writes().length === 1, 3000, 'open'); theLock.onState(st(true));     // (open, the lock is off the socket and asks again on its own; here told by hand)
    await until(() => writes().length === 2, 3000, 'handed back'); assert.strictEqual(writes()[1].h, '2F 60 FD 00'); await page(/Locked by BCS/i); await sleep(300); const n1 = sent.length; await sleep(700); assert.strictEqual(sent.length, n1); assert.deepStrictEqual(keys(), ['lock:logo']);
    theLock.onState(st(false)); await page(/Flap position|Open/); console.log('ok   locked while the flap is held: handed back first, then silent');
    clearInterval(beat);

    /* the runs */
    const { Runs } = require(path.join(js, 'runs')), r = new Runs(null, { info() {}, warn() {} });
    let v = 0, tm = 0; r.speed(0, 0); while (v < 290) { tm += 50; v = tm / 1000 * 25; r.speed(v, tm); }                  // 25 km/h each second
    assert.ok(Math.abs(r.last.hundred - 4) < .02 && Math.abs(r.last.hundred2 - 4) < .02, JSON.stringify(r.last)); assert.ok(Math.abs(r.last.quarter - Math.sqrt(2 * 402.336 / (25 / 3.6))) < .1, 'quarter ' + r.last.quarter);
    for (let q = 1500; q <= 6000; q += 50) r.power(q, 400, 3, q); r.power(5000, 0, 3, 6100); assert.ok(r.pull && r.pull.gear === 3 && r.pull.pts.every((p) => p[1] === 400)); console.log('ok   runs: 0-100, 100-200, the quarter mile, the pull');
    console.log('BCS Engine: OK (' + process.version + ')'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
