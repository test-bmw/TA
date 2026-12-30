'use strict';

// bcs-cluster-d (native/bcs-cluster-d), BCS CLUSTER's service, as it lies on the car, and the built app beside it (python3 kit/tools/build.py bcs_cluster_theme), each in a process of its own,
// against a stand-in renderer and a stand-in car that refuses the service some of its signals.
//   node kit/tools/test_cluster_service.js

const assert = require('assert'), cp = require('child_process'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), A = path.join(ROOT, 'apps', 'bcs_cluster_theme'), N = path.join(ROOT, 'native', 'bcs-cluster-d'), STAGE = path.join(ROOT, 'dist', 'bcs_cluster_theme');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- the app, a process of its own: the head unit's stub, told what to press ---------- */
if (process.argv[2] === 'app') {
    const dir = process.argv[3], { headUnit } = require('./hu-stub');
    process.env.MGU_RENDERD_FILE = path.join(dir, 'stream.bin');
    const say = (o) => process.send(o), show = (k) => (...a) => { if (k !== 'debug') say({ log: k + ' ' + a.map((x) => (x && x.stack) || (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ') }); };
    const hu = headUnit(STAGE, { dataDir: path.join(dir, 'data'), image: () => Promise.resolve(), log: { info: show('info'), warn: show('warn'), debug() {}, error: show('error') } }), H = {};
    hu.ctx.signals = { watch: async (i, n, h) => { Object.keys(h).forEach((k) => { (H[k] = H[k] || []).push(h[k]); }); say({ watch: i + ' ' + Object.keys(h).join(' ') }); return {}; } };
    const strs = [], P = require(path.join(hu.kitDir, 'record')).Recorder.prototype, text = P.text; P.text = function (q) { strs.push(String(q)); return text.apply(this, arguments); };
    hu.display.gpu.touch = true; let drawn = '';
    const frame = async () => { strs.length = 0; await hu.loopFn(); if (strs.length) drawn = strs.join(' | '); return drawn; };
    process.on('message', async (m) => {
        try {
            if (m.feed) (H[m.feed] || []).forEach((h) => h(m.v));
            if (m.tap) { await frame(); const t = hu.display.pageTargets.find((x) => x.key === m.tap); if (!t) throw new Error('no ' + m.tap + ' in ' + hu.display.pageTargets.map((x) => x.key)); if (m.hold !== undefined) t.hold(m.hold); else t.run(); await sleep(150); }
            if (m.id) say({ id: m.id, page: await frame(), settings: hu.settings.values, engine: Object.keys(require.cache).some((k) => /engine\.js$/.test(k)) });
        } catch (e) { say({ id: m.id, error: e.stack }); }
    });
    hu.start(); hu.display._place(); hu.ui.open('VIEW').then(() => say({ up: true }));
    return;
}

const fake = require(path.join(ROOT, 'tools', 'cluster_preview', 'fake_render')), { FEED_BASE } = require(path.join(A, 'store_lock')), { INTRO_MS } = require(path.join(A, 'scene'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-cs-')), S = (n) => path.join(dir, n);
async function until(fn, ms, what) { const e = Date.now() + (ms || 4000); while (!fn()) { if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(10); } }

const kids = new Set(), out = [];
process.on('exit', () => kids.forEach((k) => { try { k.kill('SIGKILL'); } catch (e) { /* gone */ } }));

(async () => {
    cp.execFileSync('python3', [path.join(ROOT, 'tools', 'cluster_service.py'), '--check']);
    /* the files as they lie on the car: nothing else is there, so a file left out of the list is found here */
    const cj = JSON.parse(fs.readFileSync(path.join(N, 'component.json'))); fs.mkdirSync(S('current')); fs.mkdirSync(S('current/app'));
    cj.files.forEach((f) => fs.writeFileSync(S('current/' + f.path), fs.readFileSync(path.join(N, f.from))));
    assert.strictEqual(cj.version, JSON.parse(fs.readFileSync(path.join(A, 'app.json'))).version, 'one version for both');
    { const seen = cj.files.map((f) => f.path); cj.files.filter((f) => /[.]js$/.test(f.path)).forEach((f) => { const src = fs.readFileSync(path.join(N, f.from), 'utf8'); (src.match(/require[(]'[.]\/([\w/]+)/g) || []).forEach((q) => { const n = q.split('./')[1]; assert.ok(seen.indexOf(path.posix.join(path.posix.dirname(f.path), n + '.js')) >= 0, f.path + ' needs ' + n); }); }); }
    { const src = ['clusterd.js', 'signals.js'].map((n) => fs.readFileSync(path.join(N, n), 'utf8')).join('') + ['engine.js', 'link.js'].map((n) => fs.readFileSync(path.join(A, n), 'utf8')).join(''); assert.ok(!/callMethod|setValue|[.]proxy[(]|signals[.](set|call)/.test(src), 'nothing is ever sent to the car'); }

    /* the car: a native module for the service that hears what this test says; three of its interfaces are refused */
    fs.writeFileSync(S('someip.js'), `const net = require('net'), REFUSED = /DoorsWindows|VehicleCondition|HmiMediaState/, subs = {}, last = {};
let buf = ''; const s = net.connect(${JSON.stringify(S('car.sock'))}); s.setEncoding('utf8'); s.on('error', () => {}); s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); last[m.f] = m.v; (subs[m.f] || []).forEach((f) => f(m.v)); } });
let busy = 0; const one = (fn) => { if (busy++) throw new Error('two calls at once'); return new Promise((r) => setTimeout(r, 2)).then(() => { busy--; return fn(); }); };
let n = 0; exports.buildProxy = (cfg) => one(() => { if (/VehicleInformation/.test(cfg.name) && !n++) throw new Error('not ready yet'); return { init: () => (REFUSED.test(cfg.name) ? Promise.reject(new Error('refused')) : Promise.resolve()), isAvailable: () => true, subscribeToAvailability: () => Promise.resolve(),
  subscribe: (q) => { (subs[q.name] = subs[q.name] || []).push(q.onReceive); return Promise.resolve(); }, getValue: (f) => (last[f] !== undefined ? Promise.resolve(last[f]) : Promise.reject(new Error('none'))), callMethod: () => { throw new Error('sent'); }, setValue: () => { throw new Error('sent'); } }; });`);
    fs.writeFileSync(S('schema.js'), `module.exports = (all, name) => { require('fs').appendFileSync(${JSON.stringify(S('converted'))}, name + '\\n'); if (/ResetLogic$/.test(name)) throw new Error('none'); const f = {}; all.fields.forEach((k) => { f[k] = { getter: { id: 1 } }; }); return { name: name, instances: { main: 1 }, fields: f, events: {} }; };`);
    const names = []; { const app = JSON.parse(fs.readFileSync(path.join(A, 'app.json'))).signals; Object.keys(app).forEach((i) => Object.keys(app[i]).forEach((f) => { if (f[0] !== '_') names.push(f); })); }
    fs.writeFileSync(S('ifaces.json'), JSON.stringify({ fields: names }));
    const cars = new Set(), now = {}, carSrv = net.createServer((c) => { cars.add(c); c.on('error', () => {}); c.on('close', () => cars.delete(c)); Object.keys(now).forEach((f) => c.write(JSON.stringify({ f: f, v: now[f] }) + '\n')); });
    await new Promise((r) => carSrv.listen(S('car.sock'), r));
    let app = null; const feed = (f, v) => { now[f] = v; cars.forEach((c) => c.write(JSON.stringify({ f: f, v: v }) + '\n')); if (app && app.connected) app.send({ feed: f, v: v }); };
    let kmh = 0; const speed = setInterval(() => { if (kmh !== null) feed('statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(kmh * 64) }); }, 100); speed.unref();
    const gear = (g, st) => feed('statusGearboxDrive', { statusActualGearDrive: g, statusActualStageDrive: st }); gear('N_OR_P', 'P');

    const f = await fake.start(S('cr.sock')), visible = () => Array.from(f.layers.values()).filter((l) => l.visible && !l.canvas).length, hudOn = () => Array.from(f.hudLayers.values()).some((l) => l.visible);
    /* the BCS Store's updater */
    let word = { on: true, comps: [] }; const ups = new Set(), stateNow = () => JSON.stringify({ type: 'state', sources: [{ id: 'f', type: 'https', label: FEED_BASE + '?id=3fa9c21b-0000-4000-8000-000000000000&v=3', status: 'ok' }], components: [{ id: 'bcs_store', installed: '3.6.4' }].concat(word.on ? [] : [{ id: 'bcs-remote-lock', source: 'f' }], word.comps) }) + '\n';
    const upd = net.createServer((c) => { ups.add(c); c.on('error', () => {}); c.on('close', () => ups.delete(c)); c.write(stateNow()); }); await new Promise((r) => upd.listen(S('updater.sock'), r)); const tell = () => ups.forEach((c) => c.write(stateNow()));
    const licence = (n) => [{ id: 'bcs-lic-cluster-on-' + new Date(Date.now() + 8 * 3600000 + n * 86400000).toISOString().slice(0, 10).replace(/-/g, ''), source: 'f' }];

    ['data', 'state', 'nav', 'shm'].forEach((n) => fs.mkdirSync(S(n)));
    const env = Object.assign({}, process.env, { BCS_CLUSTER_D_SOCK: S('ctl.sock'), BCS_CLUSTER_D_HOME: S('current/component.json'), BCS_CLUSTER_D_STATE: S('state'), BCS_CLUSTER_D_GROUP: 'none-x', BCS_CLUSTER_D_AWAY: '3000', BCS_SOMEIP: S('someip.js'), BCS_IFACES: S('ifaces.json'), BCS_SCHEMA: S('schema.js'),
        BCS_NEED_MS: '1500', BCS_ALIVE_MS: '2500', BCS_THEME_DIR: S('shm'), BCS_CLUSTER_CR: S('cr.sock'), BCS_UPDATER_SOCK: S('updater.sock'), BCS_LOCK_AGAIN: '0', BCS_NAV_MAP_DIR: S('nav'), BCS_NAV_D_SOCK: S('navd.sock'), BCS_TUBE_NOW: S('tube') });
    const watchKid = (k, name) => { kids.add(k); let t = ''; const take = (d) => { t += d; let i; while ((i = t.indexOf('\n')) >= 0) { out.push(name + ': ' + t.slice(0, i)); t = t.slice(i + 1); } }; k.stdout.on('data', take); k.stderr.on('data', take); k.on('exit', (c, s) => { kids.delete(k); k.gone = true; out.push(name + ' ended ' + c + ' ' + s); }); return k; };
    const service = (more) => watchKid(cp.spawn(process.execPath, [S('current/clusterd.js')], { env: Object.assign({}, env, more), stdio: ['ignore', 'pipe', 'pipe'] }), 'service');
    const end = async (k, sig) => { k.kill(sig || 'SIGTERM'); await until(() => k.gone, 3000, 'ended'); };
    const said = (re, from) => out.slice(from || 0).some((l) => re.test(l));
    let ids = 0; const startApp = async () => { const k = watchKid(cp.fork(__filename, ['app', dir], { env: env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }), 'app'); k.wait = {}; k.on('message', (m) => { if (m.log) out.push('app: ' + m.log); if (m.watch) out.push('app watches ' + m.watch); if (m.up) k.up = true; if (m.id && k.wait[m.id]) k.wait[m.id](m); }); await until(() => k.up, 9000, 'the app'); app = k; Object.keys(now).forEach((n) => k.send({ feed: n, v: now[n] })); return k; };
    const ask = (o) => new Promise((r, no) => { const id = ++ids; app.wait[id] = (m) => (m.error ? no(new Error(m.error)) : r(m)); app.send(Object.assign({ id: id }, o)); }), tap = async (k, hold) => (await ask({ tap: k, hold: hold })).page, page = async () => (await ask({})).page;
    const shows = async (re, ms, what) => { const e = Date.now() + ms; let p = ''; while (!re.test(p = await page())) { if (Date.now() > e) throw new Error(what + ': ' + p); await sleep(100); } return p; };

    /* ---------- the very first start: nothing before the app has said that this car is open, and that somebody agreed ---------- */
    fs.writeFileSync(S('data/settings.json'), JSON.stringify({ set: 1300, agreed: 1, on: true, hud: true, theme: 'mroad', start_anim: false, redline: 6500 }));
    let sv = service(); await until(() => fs.existsSync(S('ctl.sock')), 5000, 'the socket'); await sleep(2500);
    assert.strictEqual(f.conns.size, 0, 'not opened by BCS yet: nothing even made');
    await startApp(); await until(() => visible() > 10 && hudOn(), 9000, 'the app\'s settings, taken over: M ROAD');
    let p = await shows(/M ROAD: On the cluster/, 5000, 'the page says so'); assert.ok(/On the HUD now \| Gauges/.test(p) && /License \| to \d/.test(p), p);
    { const q = await ask({}); assert.strictEqual(q.engine, false, 'the app has not even read the engine'); assert.strictEqual(q.settings.theme, 'mroad'); }
    assert.ok(!said(/two calls at once|uncaught|ERROR/), out.join('\n')); assert.ok(f.conns.size === 2, 'one drawer: the cluster and the HUD');
    assert.ok(said(/not ready yet/) , 'what was not ready is tried again'); await until(() => JSON.parse(fs.readFileSync(S('state/gate.json'))).open === true, 1000, 'BCS\'s word kept');

    /* ---------- the control panel ---------- */
    await tap('set:theme:msport'); await shows(/M SPORT: On the cluster/, 9000, 'another theme'); await sleep(INTRO_MS + 500); assert.strictEqual((await ask({})).settings.theme, 'msport', 'kept in the app too');
    await until(() => JSON.parse(fs.readFileSync(S('state/settings.json'))).theme === 'msport', 1000, 'and by the service'); assert.strictEqual(JSON.parse(fs.readFileSync(path.join(S('shm'), 'bcs-theme-cluster-' + process.getuid() + '.json'))).theme, 'msport', 'BCS Engine hears of it');
    await tap('act:start'); await until(() => visible() === 0 && !hudOn(), 3000, 'STOP'); await shows(/Stopped/, 2000, 'stopped'); await tap('act:use'); await until(() => visible() > 10 && hudOn(), 9000, 'START'); await sleep(INTRO_MS + 500);
    { const rpm = () => { const l = Array.from(f.layers.values()).filter((q) => q.visible).map((q) => f.ops('link').find((m) => m.ref === q.ref && m.name === 'u_rpm')).find(Boolean), v = l && f.ops('value').filter((m) => m.ref === l.value).slice(-1)[0]; return v ? Number(v.v) : 0; };
      await shows(/PRESS TO REV \|/, 5000, 'ready to rev'); await tap('act:rev', true); await sleep(1500); assert.ok(rpm() > 0.15, 'PRESS TO REV: ' + rpm()); await tap('act:rev', false); await sleep(2000); assert.ok(rpm() < 0.01, 'let go: ' + rpm()); }
    p = await tap('set:tab:start'); p = await shows(/service started/, 2000, 'the wake log is the service\'s'); await tap('set:tab:hud'); await tap('set:hud'); await until(() => !hudOn(), 3000, 'the HUD off'); await tap('set:hud'); await until(hudOn, 5000, 'and on'); await tap('set:tab:theme');
    for (let i = 0; i < 9; i++) { feed('statusKombiSelection', { statusActivationInstrumentPackBC: 20 + i % 2 }); await sleep(20); } feed('statusKombiSelection', { statusActivationInstrumentPackBC: 30 }); await until(() => visible() === 0, 2000, 'nine presses of the BC button'); await shows(/Stopped with the BC button/, 2000, 'the page knows'); await tap('act:use'); await until(() => visible() > 10 && hudOn(), 9000, 'START');

    /* ---------- the signals the car refuses the service come through the app ---------- */
    const DR = (a) => feed('CentralLockingSystemAndPanelStatus', { statusDoorSwitchDRD: a, statusDoorSwitchPSD: 'TUER_GESCHLOSSEN', statusDoorSwitchDRDR: 'TUER_GESCHLOSSEN', statusDoorSwitchPSDR: 'TUER_GESCHLOSSEN' }), V = (v) => feed('VehicleCondition', { statusConditionVehicle: v });
    await until(() => said(/app watches de.bmw.body.DoorsWindowsRoofMirrors/) && said(/app watches de.bmw.infrastructure.VehicleCondition/), 9000, 'asked of the app'); assert.ok(!said(/app watches .*statusCarSpeed2/), 'what it hears itself is not');
    DR('TUER_GESCHLOSSEN'); V('FAHREN'); await sleep(300); V('FAHRBEREITSCHAFT_BEENDEN'); await sleep(200); V('WOHNEN'); await sleep(1200); assert.ok(visible() > 10, 'engine off: it stays'); DR('TUER_OFFEN'); await until(() => visible() === 0, 3000, 'the driver\'s door: closed'); DR('TUER_GESCHLOSSEN'); V('FAHRBEREITSCHAFT_HERSTELLEN'); V('FAHREN'); await until(() => visible() > 10 && hudOn(), 9000, 'started again');
    console.log('ok   the service: silent until the app has opened it, the app\'s settings taken over, its pages, refused signals through the app');

    /* ---------- the next start of the head unit: long before the app ---------- */
    await end(app); app = null; await sleep(300); assert.ok(visible() > 10, 'the app ends: nothing changes'); assert.ok(!sv.gone);
    await end(sv); await until(() => f.conns.size === 0, 1000, 'told to stop: gone at once');
    fs.unlinkSync(S('converted')); let t0 = Date.now(); sv = service(); await until(() => visible() > 10 && hudOn(), 8000, 'there without the app'); const first = Date.now() - t0; assert.ok(first < 5000, 'soon: ' + first); assert.ok(!fs.existsSync(S('converted')), 'the catalogue is not read again');
    await sleep(INTRO_MS + 1500);
    { const made = () => f.ops('layer').length, n = made(), h = f.hudLog.filter((e) => e.m && e.m.op === 'layer').length; let low = 99; const eye = setInterval(() => { low = Math.min(low, visible()); }, 10); await startApp(); await shows(/M SPORT: On the cluster/, 5000, 'the app comes'); await sleep(2500); clearInterval(eye); assert.ok(low > 10, 'never away'); assert.strictEqual(made(), n, 'nothing made again'); assert.strictEqual(f.hudLog.filter((e) => e.m && e.m.op === 'layer').length, h); }
    console.log('ok   the next start: the gauges ' + (first / 1000).toFixed(1) + ' s after the service starts, without the app; the app comes and goes unseen');

    /* ---------- the lock and the license reach it; both hold without the app ---------- */
    word.on = false; tell(); await until(() => f.conns.size === 0, 2500, 'locked: gone'); await end(app); app = null; await end(sv); sv = service(); await sleep(3000); assert.strictEqual(f.conns.size, 0, 'and stays so at the next start'); word.on = true; await startApp(); await until(() => visible() > 10, 9000, 'opened again');
    word.comps = licence(-1); tell(); await until(() => f.conns.size === 0, 4000, 'the license is over'); p = await shows(/License expired/, 3000, 'its page'); assert.ok(/Scan to contact BCS Team/.test(p), p); await end(app); app = null; await end(sv); sv = service(); await sleep(3000); assert.strictEqual(f.conns.size, 0, 'at the next start too');
    word.comps = licence(300); await startApp(); await until(() => visible() > 10 && hudOn(), 9000, 'renewed'); await end(app); app = null;
    { const j = JSON.parse(fs.readFileSync(S('state/license.json'))); assert.ok(j.by === 'bcs' && j.end > Date.now()); await end(sv); fs.writeFileSync(S('state/license.json'), JSON.stringify(Object.assign({}, j, { end: Date.now() - 3 * 86400000 }))); sv = service(); await sleep(3000); assert.strictEqual(f.conns.size, 0, 'it runs out here too, with no app to say so'); await startApp(); await until(() => visible() > 10, 9000, 'BCS\'s word counts again'); }
    console.log('ok   the BCS lock and the license, with and without the app');

    /* ---------- the service falls over: the app draws, and hands back; what was chosen meanwhile is kept ---------- */
    let n = out.length; await end(sv, 'SIGKILL'); await until(() => f.conns.size === 0, 1000, 'gone with it'); await until(() => said(/the engine runs in the app/, n), 6000, 'the app takes over'); await until(() => visible() > 10, 9000, 'drawn by the app');
    await shows(/M SPORT: On the cluster/, 5000, 'its page'); await tap('set:theme:id7_m'); await shows(/ID7 M: On the cluster/, 9000, 'another theme there'); n = out.length; sv = service(); await until(() => said(/the engine runs in the service/, n), 5000, 'handed back'); await shows(/ID7 M: On the cluster/, 9000, 'as chosen meanwhile'); await sleep(500); assert.strictEqual(f.conns.size, 2, 'one drawer only');
    assert.strictEqual(JSON.parse(fs.readFileSync(S('state/settings.json'))).theme, 'id7_m');
    /* one that is stuck: the same */
    n = out.length; sv.kill('SIGSTOP'); await until(() => said(/service: no answer/, n), 32000, 'stuck: noticed'); sv.kill('SIGCONT'); await shows(/ID7 M: On the cluster/, 9000, 'it goes on: back'); await sleep(3500); assert.strictEqual(f.conns.size, 2);
    console.log('ok   the service gone or stuck: the app draws until it is back');

    /* ---------- BMW's own cluster is never lost: the app removed, or a service that keeps falling over ---------- */
    await end(app); app = null; await end(sv); sv = service({ BCS_NO_APP_MS: '4000' }); await until(() => visible() > 10, 4000, 'the gauges'); kmh = 50; gear('G3', 'D'); await sleep(4500); assert.ok(visible() > 10, 'while it drives they stay'); kmh = 0; gear('N_OR_P', 'P'); await until(() => f.conns.size === 0, 4000, 'no app: BMW\'s own'); await end(sv); sv = service(); await sleep(3000); assert.strictEqual(f.conns.size, 0, 'at the next start too'); await startApp(); await until(() => visible() > 10, 9000, 'the app is back');
    await end(app); app = null; await end(sv, 'SIGKILL'); fs.writeFileSync(S('state/starts.json'), '{"n":0}'); for (let i = 0; i < 3; i++) { sv = service(); await sleep(900); await end(sv, 'SIGKILL'); } sv = service({ BCS_ALIVE_MS: '60000' }); await sleep(3000); assert.strictEqual(f.conns.size, 0, 'three starts that did not last: nothing drawn'); await startApp(); await until(() => visible() > 10, 9000, 'with the app there: again');
    /* broken files: as if there were none, never a crash */
    await end(app); app = null; await end(sv); ['settings.json', 'gate.json', 'license.json', 'interfaces.json', 'starts.json'].forEach((q) => fs.writeFileSync(S('state/' + q), '{"x":')); sv = service(); await sleep(2500); assert.ok(!sv.gone && f.conns.size === 0); await startApp(); await until(() => visible() > 10, 9000, 'from the app again');
    { const mb = Number((/VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + sv.pid + '/status', 'utf8')) || [])[1]) / 1024, am = Number((/VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + app.pid + '/status', 'utf8')) || [])[1]) / 1024; console.log('     (memory here: service ' + mb.toFixed(0) + ' MB, the app beside it ' + am.toFixed(0) + ' MB)'); assert.ok(mb < 260, 'well under its limit'); }
    assert.ok(!said(/uncaught|TypeError|ReferenceError|two calls at once/), out.filter((l) => /uncaught|Error/.test(l)).join('\n'));
    console.log('ok   without its app, falling over, broken files: BMW\'s own, until the app is there');
    await end(app); await end(sv); process.exit(0);
})().catch((e) => { console.error('FAIL', e); console.error(out.slice(-40).map((l) => l.slice(0, 400)).join('\n')); process.exit(1); });
