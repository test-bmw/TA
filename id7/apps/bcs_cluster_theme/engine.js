// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's engine (1.39.0; up to 1.38.0 a part of main.js, moved here as it was): reads the car (data.js, listens only), decides when the cluster is ours and draws it and
 * the head-up display (scene.js, hud_scene.js, through bcs-nav-render). It knows no centre screen. It runs in one of two places, never in both:
 *   bcs-cluster-d   the car's own service (native/bcs-cluster-d), which the head unit starts long before any app
 *   the app         only where that service is not installed, or does not answer (main.js, link.js)
 *
 * o: settings { get, set }, log, dir (its files), signals, hmiLanguage(), lock { locked() }, lic (license.js), hold() (more reasons to draw nothing: why, or ''), tubes (feeds.js), started (for the wake log),
 *    drawnMs (the page answers a tap first), kick() / touch(): what view() says changed, by a tap or not
 */
const path = require('path');
const M = require('./model');
const T = require('./themes');
const { CarData } = require('./data');
const { ClusterScene, PAGE_NAME, warm } = require('./scene');
const { HudScene } = require('./hud_scene');
const { NavFeed, MediaFeed, HudFeed, NavLink } = require('./feeds');
const { ThemeLink } = require('./theme_link');
const W8 = require('./welcome');
const { RevTest } = require('./rev_test');

const TICK_MS = 200, WAKE_HOLD_MS = 500, ASK_MS = 400, ASK_FOR_MS = 15000, RPM_EVERY = 16, G_EVERY = 40, HUD_WAIT_MS = 8000, STOP = require('./stop'), FIRST_MAX_MS = 15000, DARK_MS = 8000, AGAIN_MS = 25000, ENGINE_MS = 6000, DOWN_MS = 600000, LICENSE_MS = 10000, OPENED_MS = 500;      // DARK_MS: black over BMW's own closing at most

function engine(o) {
    const { settings, log, lock, lic, dir } = o, env = process.env, ctx = { signals: o.signals, hmiLanguage: o.hmiLanguage }, DRAWN_MS = o.drawnMs || 0;
    const kick = () => o.kick(), touch = () => o.touch(), agreed = () => settings.get('agreed') === M.AGREED;
    let s = M.clean((k) => settings.get(k)), car = null, held = false, gone = false;      // held: the license is over (a car that drives keeps its gauges until it stands)
    const shut = () => lock.locked() || (o.hold && o.hold()) || (held ? lic.why() : false), page_ = { tab: 'theme', mode: 'main' };       // page_: what the centre screen shows

    let scene = null, hud = null, hudOn = false, hudAt = 0, licAt = 0, hudRebuild = false, hdec = { show: false, now: true, why: '' }, hudWaits = 0, rebuild = false, dec = { show: false, now: true, why: '' }, rollAt = 0;
    const media = new MediaFeed(ctx, log, dir, o.tubes), nav = new NavFeed(), hudFeed = new HudFeed(), navLink = new NavLink(log, () => { if (hud) hud.beside(navLink.tall); });
    let navOut = nav.out, navAt = 0, rpmAt = 0, rpmTimer = null, gAt = 0;
    const units = () => ({ speed: s.speed, temp: s.temp, power: s.power, tank: s.tank, lhd: s.lhd });
    const guard = (fn) => (a) => { try { fn(a); } catch (e) { log.error('cluster', e); } };
    /* waking (welcome.js): hi: shown before the speed is read (model.js welcome()) */
    const wake = new W8.Wake(), diary = new W8.Diary(path.join(dir, 'wakes.json'), log), power = new W8.Power(path.join(dir, 'power.json'), log), presses = new W8.Presses();
    let still_ = false;        // still_: switched off, shown until BMW's cluster closes
    let hi = false, holdTill = 0, askAt = 0, tried = false, bcStop = false, off = false, offAt = 0, down = false, quick = false, openAt = 0, startSeen = false, shownAt = 0, firstAt = 0;      // off: BMW's cluster shuts down, or is dark; firstAt: since when the start waits for the gear
    const wakeHead = (what) => new Date(Date.now() + (car.ahead || 0)).toISOString().slice(11, 16) + ' ' + what;
    const NAMES = { statusCarSpeed2: 'SPEED', statusGearboxDrive: 'gear', powerStateDetailed: 'power state', statusEngineSpeed2: 'rpm', statusFESVehicleDynamicSwitchHMI: 'mode', statusKombiSelection: 'BC' };
    const EACH = ['powerStateDetailed', 'statusGearboxDrive', 'statusKombiSelection'];
    // three wakes in a row that never got to the gauges, or the renderer keeping us off the display: no welcome any more, until it is switched on again
    function noWelcome(why) { settings.set('welcome', false); settings.set('welcome_off', why); settings.set('welcome_try', 0); s = M.clean((k) => settings.get(k)); log.warn('welcome turned off: ' + why); kick(); }
    function triedOne(on) {
        if (on === tried) return;
        tried = on; settings.set('welcome_try', on ? (Number(settings.get('welcome_try')) || 0) + 1 : 0);
    }
    if (s.welcome && Number(settings.get('welcome_try')) >= M.WELCOME_TRIES) noWelcome('it did not get to the gauges ' + M.WELCOME_TRIES + ' times');
    /* PRESS TO REV (rev_test.js): only what our gauges draw. d stays the car's own for every decision */
    const revs = (v) => { if (scene) scene.rpm(v); if (hud) hud.rpm(v); };
    const rev = new RevTest({ now: () => [car.now(units()), !!scene && scene.state === 'shown'], redline: () => s.redline, put: revs, done: () => { revs(car.now(units()).rpm); touch(); } });
    const drawn = (d) => (rev.on ? Object.assign({}, d, { rpm: Math.round(rev.v) }) : d);
    car = new CarData({
        onHeard: (k, v) => { if (k === 'powerStateDetailed') powered(v); if (diary.open) diary.note(NAMES[k] || k.replace(/^status/, ''), k === 'statusGearboxDrive' && v ? v.statusActualStageDrive : v, EACH.indexOf(k) >= 0); },
        onCondition: guard((v) => condition(v)),
        onSpeed: guard(() => {
            if (car.kmh >= 0.8) rollAt = Date.now();
            if (!scene) return;
            // a theme for standing only goes the moment the car says it rolls, not at the next tick
            if (car.kmh >= 0.8 && dec.show && (T.THEMES[scene.o.theme] || {}).parked) { tick(); return; }
            const n = car.now(units()); scene.speed(n.speed, n.speedNow, n.brake);
        }),
        onRpm: guard(() => {
            if (!(scene || hud) || rpmTimer || rev.on) return;
            const go = () => { rpmTimer = null; rpmAt = Date.now(); if (rev.on) return; if (scene) scene.rpm(car.rpm); if (hud) hud.rpm(car.rpm); };
            const wait = RPM_EVERY - (Date.now() - rpmAt);
            if (wait <= 0) go(); else rpmTimer = setTimeout(guard(go), wait);
        }),
        // the gear the moment it changes, not at the next tick
        onGear: guard(() => { if (scene && ['shown', 'start', 'intro', 'arming'].indexOf(scene.state) >= 0) tick(); }),
        // a door the moment it opens
        onDoors: guard(() => { leaves(); log.info('doors: ' + JSON.stringify(car.doorsRaw).slice(0, 600)); if (scene && ['shown', 'intro'].indexOf(scene.state) >= 0) tick(); if (page_.tab === 'seats') kick(); }),
        onBelts: guard(() => { log.info('belts: ' + JSON.stringify(car.beltsRaw).slice(0, 700) + ' seats: ' + JSON.stringify(car.seatsRaw).slice(0, 700)); if (scene && ['shown', 'intro'].indexOf(scene.state) >= 0) tick(); if (page_.tab === 'seats') kick(); }),
        // the dot goes where the body is pushed: braking forward (up), a left bend to the right
        onG: guard(() => { const t = Date.now(); if (!scene || t - gAt < G_EVERY) return; gAt = t; scene.g(s.g_flip ? -car.gLat : car.gLat, car.gLong); }),
        // pressed quickly STOP_PRESSES times: STOP, from the steering wheel, with the centre screen gone too
        onBc: guard((why) => {
            if (s.on && presses.press()) { log.info('stopped with the BC button'); bcStop = true; set('on', false); return; }
            if (scene && scene.next()) log.info('left side: ' + why);
        }),
    });
    /* the M start animation: at every power on, once: the app starts, START is pressed, the car wakes again (the head unit slept, or its speed was not read for a
     * minute), or the head unit's power state comes back to full */
    let startDue = true, lastStart = '';
    const clockNow = () => new Date(Date.now() + (car.ahead || 0)).toISOString().slice(11, 19);
    /* the head unit's power state: only written down. The car's own state (welcome.js kombi()): BMW's cluster shuts down: our shutdown animation in its place, and black
     * until it is dark; it starts up: our M start in its place; somebody gets in: the same */
    let cond = null, startedAt = -1e9;
    const heardAs = (v) => { const d = car.now(units()); power.hear(v, new Date(Date.now() + (car.ahead || 0)).toISOString().slice(5, 19).replace('T', ' '), (d.gear || 'gear ?') + (d.rpm > 0 ? ', engine on' : '') + (d.fresh ? '' : ', no speed')); };
    const powered = (v) => heardAs(v);
    /* BMW's cluster closes now: ours with it, with its shutdown animation */
    const closed = (why, door) => { log.info('BMW\'s cluster closes: ' + why); off = true; quick = !!door; offAt = W8.run(); down = false; setTimeout(tick, 0); };
    const leaves = () => { if (down && car.doors && car.doors[0]) closed('the driver\'s door', true); };
    function condition(v) {
        const n = W8.conditionOf(v), was = cond; if (n === null || n === was) return;
        cond = n; heardAs('car=' + W8.short(v.statusConditionVehicle));
        const what = W8.kombi(was, n), d = car.now(units());
        // (1.35.0, the owner's word: BMW's cluster stays on with the engine off, until the driver's door opens; so does ours. Nobody in it any more: the same. No door ever heard: at once, as before)
        if (what === 'close' && !(d.fresh && d.moving)) { offAt = W8.run(); if (n > 3 && car.doors) down = true; else closed(n > 3 ? 'switched off' : 'nobody in it'); }
        else if (down && n <= 3) closed('nobody in it');
        if (what === 'open' || what === 'enter') {
            off = down = false;
            const up = scene && ['start', 'intro', 'shown', 'arming'].indexOf(scene.state) >= 0;
            if (!up) startDue = true; else if (s.start_anim && scene.state === 'shown' && W8.run() - startedAt > AGAIN_MS && d.gear === 'P' && !d.moving) scene.replay();
        }
        if (what) { log.info('BMW\'s cluster: ' + what); setTimeout(tick, 0); }
    }
    /* going off: with the shutdown animation? Stopped or switched off, standing */
    const ends = (d) => s.start_anim && (!s.on || off) && !d.moving;
    /* the car's own language ("zh_CN"), for a theme with words in more than one (id7_m.js); not said: English */
    const carLang = () => { try { return (ctx.hmiLanguage && ctx.hmiLanguage()) || ''; } catch (e) { return ''; } };
    /* the page last seen is kept: one for the M themes, one for PINK RACER ANYA and BLACK UNIT 01 (its name is an older theme's), one for POCKET RACER */
    const pageKey = (id) => (id === 'pocket_racer' ? 'page_racer' : /^(black_unit_01|anya|neon_coast)$/.test(id) ? 'page_overdrive' : 'page_msport');
    function makeScene() {
        const sc = new ClusterScene({ theme: s.theme, dataDir: dir, start: () => s.start_anim && startDue, end: true, hudReady: (all) => !hdec.show || (all ? !!hud && (hud.ready() || ['arming', 'ready', 'connecting', 'closing'].indexOf(hud.state) < 0) : !hud || hud.there() || ['arming', 'ready', 'connecting'].indexOf(hud.state) < 0), bottom: s.bottom, sign: s.sign, line: s.line, redline: s.redline, shift: M.shiftAt(s.redline), pages: M.pagesFor(s), speed_top: s.speed_top, sky: s.sky, lang: s.lang === 'auto' ? carLang() : s.lang, motion: s.theme === 'pocket_racer' ? s.racer_motion : s.art_motion, page: settings.get(pageKey(s.theme)) || (pageKey(s.theme) === 'page_msport' ? undefined : 'empty'), socket: env.BCS_CLUSTER_CR, log: log });
        sc.on('smooth', (o) => { lastStart = clockNow() + ' ' + s.theme + ': ready in ' + (o.ready / 1000).toFixed(1) + ' s, longest pause of the app ' + o.gap + ' ms' + (o.at ? ' at ' + (o.at / 1000).toFixed(1) + ' s' : '') + (o.late ? ', came late: ' + o.late : ''); log.info('start: ' + lastStart); });
        sc.on('state', (st) => { log.info('cluster: ' + st); touch(); if (st === 'arming') kick();        // ("Starting" is drawn now, before the animation: while it plays the page stands still)
            diary.note(st === 'start' ? 'M ANIMATION' : st === 'shown' ? 'OUR THEME' : 'ours ' + st);
            if (st === 'start' && hi) triedOne(true); if (st === 'shown' || st === 'ready') triedOne(false);
            if (st === 'quarantine' && s.welcome && wake.since() < M.WELCOME_MS) noWelcome('the display renderer kept it off');
            if (st === 'start') startedAt = W8.run(); if (st === 'start' || st === 'intro') startDue = false; if (st === 'intro' && hud) hud.hold(false); if (st === 'ready' || st === 'intro') setTimeout(tick, 0); });
        sc.on('page', (p) => { settings.set(pageKey(sc.o.theme), p); touch(); });
        return sc;
    }
    function dropScene() { if (scene) scene.close(); scene = null; rebuild = false; }
    let ruler = false;                         // the measuring frame, parked, while the HUD page is open
    const hudTheme = () => s.theme;
    function dropHud() { if (hud) hud.close(); hud = null; hudRebuild = false; }
    function tickHud(d, t) {
        const was = hdec.why + hdec.show;
        const outMs = ends(d) && scene && (scene.state === 'shown' || scene.shutting) ? STOP.endOf(scene.o.theme) * 1000 : 0;
        hdec = M.decideHud({ off: off, first: firstAt > 0, welcome: hi || still_, s: s, agreed: agreed(), locked: shut(), fresh: d.fresh, moving: d.moving, still: d.still && t - rollAt >= M.STOOD_MS, gear: d.gear, broken: brokenNow(), nav: hudOn && !navLink.beside });
        if (was !== hdec.why + hdec.show) { log.info('hud wanted: ' + (hdec.show ? 'yes' : 'no, ' + hdec.why)); touch(); }
        const keep = s.on && s.hud && agreed() && !shut();
        if (keep && !navLink.beside && t - hudAt >= 1000) { hudAt = t; hudFeed.poll((on) => { hudOn = on; }); }
        if (ruler && (page_.tab !== 'hud' || page_.mode !== 'main' || d.moving)) { ruler = false; kick(); }
        if (hud && (hud.id !== hudTheme() || !!hud.o.frame !== ruler)) hudRebuild = true;
        if (!keep || hudRebuild) {
            if (hud) {
                hud.show(false, hdec.now && !hudRebuild, outMs);
                if (['shown', 'arming', 'closing'].indexOf(hud.state) >= 0) return;
                dropHud();
            }
            if (!keep) return;
        }
        if (!hud) {
            if (navLink.letGo(t)) return;
            hud = new HudScene({ theme: hudTheme(), redline: s.redline, shift: M.shiftAt(s.redline), size: s.hud_size, move: s.hud_y, top: s.hud_top, frame: ruler, socket: env.BCS_CLUSTER_CR, log: log });
            hud.on('state', (st) => { log.info('hud: ' + st); touch(); if (st === 'arming' || st === 'ready') setTimeout(tick, 0); });
        }
        // with the cluster: on the display first, clear, while the cluster gets ready too (its o.hudReady waits for this), then both starts
        // play together. A cluster that does not come (its place taken) is waited for HUD_WAIT_MS, no longer
        const waits = dec.show && hud.state !== 'shown' && !(scene && (scene.state === 'intro' || scene.state === 'shown'));
        if (!waits) hudWaits = 0; else if (!hudWaits) hudWaits = t;
        hud.hold(waits && ((scene && scene.state === 'start') || t - hudWaits < HUD_WAIT_MS));
        hud.beside(navLink.tall);
        hud.update(drawn(d));
        { const held = W8.run() < holdTill; hud.show(hdec.show && !held, hdec.now || held, outMs); }
    }
    // a theme without one of the parts it needs is no instrument: BMW's own back, until the theme or a setting is chosen anew
    const brokenNow = () => (scene && scene.o.theme === s.theme ? scene.broken().join(', ') : '');
    const tick = guard(() => {
        if (gone) return;
        const t = Date.now(), d = car.now(units(), t);
        const slept = wake.tick();
        if (slept) {
            // what stood there before the sleep goes first; the cluster comes up at the same time as we do, so a moment for it
            startDue = true; holdTill = W8.run() + WAKE_HOLD_MS; tried = false; askAt = -ASK_MS;
            diary.begin(wakeHead((wake.whole ? 'woke, asleep ' : 'the app went on, frozen ') + Math.round(slept / 60000) + ' min, ' + (d.slow && d.gear === 'P' ? 'left in P' : 'left in ' + (d.gear || '?') + ', speed ' + (d.slow ? 0 : 'not 0'))));
            if (scene) scene.show(false, true);
            if (hud) hud.show(false, true);
        }
        if (!d.fresh && car.askSpeed && wake.since() < ASK_FOR_MS && wake.since() - askAt >= ASK_MS) { askAt = wake.since(); car.askSpeed(); }
        hi = !d.fresh && M.welcome(s, { sinceWake: wake.whole ? wake.since() : Infinity, sinceUp: wake.up(), said: car.gearAt !== null && car.gearAt >= wake.from(), slow: d.slow, gear: d.gear, rpm: d.rpm });
        d.welcome = hi;             // (parked for certain though the speed is not read yet: anya.js calm)
        if (off && (slept || (d.fresh && d.moving) || (d.rpm > 400 && W8.run() - offAt > ENGINE_MS))) off = false;
        if (down && (slept || (d.fresh && d.moving) || (d.rpm > 400 && W8.run() - offAt > ENGINE_MS))) down = false; leaves(); if (down && W8.run() - offAt > DOWN_MS) closed('left on for long');
        // (switched off, the speed is no longer said: he stood, and is still there)
        const kept = down && !d.fresh && d.slow === true; if (kept) d.welcome = true;
        if (tried && wake.since() >= M.WELCOME_MS) triedOne(false);
        if (d.fresh && wake.speed()) startDue = true;
        if (t - licAt >= LICENSE_MS || licAt > t || held !== !lic.ok()) {
            licAt = t; lic.tick();
            const over = !lic.ok(), up = !!scene && ['start', 'intro', 'shown'].indexOf(scene.state) >= 0;
            if (over !== held && !(over && up && d.fresh && d.moving)) { held = over; log.info('license: ' + (held ? lic.why() : 'open') + ', to ' + lic.until()); if (!held) startDue = true; kick(); }
        }
        // the animation comes before the gauges: the gear is waited for, KNOW_MS at most, while the car is not known to roll
        const waits = s.on && s.start_anim && startDue && !d.gear && !(d.fresh && d.moving) && !(scene && ['shown', 'intro', 'start', 'closing'].indexOf(scene.state) >= 0);
        if (!waits) firstAt = 0; else if (!firstAt) firstAt = W8.run(); else if (firstAt > 0 && W8.run() - firstAt > M.KNOW_MS) firstAt = -1;
        const was = dec.why + dec.show;
        still_ = kept; dec = M.decide({ off: off, first: firstAt > 0, welcome: hi || kept, s: s, agreed: agreed(), locked: shut(), fresh: d.fresh, moving: d.moving, still: d.still && t - rollAt >= M.STOOD_MS, gear: d.gear, broken: brokenNow() });
        if (was !== dec.why + dec.show) { log.info('cluster wanted: ' + (dec.show ? 'yes' : 'no, ' + dec.why)); touch(); }
        diary.note('->', dec.show ? hi ? 'wanted (parked, speed not read yet)' : 'wanted' : dec.why, true);
        // loaded ahead only where it can be wanted; off, locked or not agreed: nothing of ours in the cluster's memory
        const keep = s.on && agreed() && !shut() && M.pagesOf(s).length > 0;
        // BCS NAV takes its own gauges off while ours are on, before ours are made: one memory for both. And it hears where our HUD leaves room
        // and nothing of BCS NAV's before the start animation, from waking to its end, FIRST_MAX_MS at most
        // (1.36.2: another theme chosen, or START, the same: up to 1.36.1 it heard so only as our start began, and took its map and cards down in the start's first second: the owner's film, four stops)
        const opening = startDue && dec.show && (!scene || scene.state !== 'shown' || scene.o.theme !== s.theme); if (!opening) openAt = 0; else if (!openAt) openAt = W8.run();
        // (and until the gauges have stood for OPENED_MS: the owner's word, "turn off the other cluster and hud draw while the animation is playing, back when the theme is ready". Without BCS NAV's it opened quickly)
        const st_ = scene ? scene.state : ''; if (st_ === 'start' || (st_ === 'intro' && startSeen)) { startSeen = true; shownAt = 0; } else if (st_ === 'shown' && startSeen) { if (!shownAt) shownAt = W8.run(); if (W8.run() - shownAt > OPENED_MS) startSeen = false; } else if (st_ !== 'intro') startSeen = false;
        const first = keep && !off && s.start_anim && (!d.gear || d.gear === 'P') && !(d.fresh && d.moving) && ((startDue && wake.up() < FIRST_MAX_MS) || (opening && W8.run() - openAt < FIRST_MAX_MS) || startSeen);
        navLink.set(keep && (dec.show || first), t, hud && hdec.show ? hud.corner() : null, first);
        tickHud(d, t);
        // another theme: this one closes, that one opens
        if (scene && scene.o.theme !== s.theme) rebuild = true;
        if (!keep || rebuild) {
            if (scene) {
                scene.show(false, dec.now && !rebuild, ends(d));
                if (['shown', 'start', 'intro', 'arming', 'closing'].indexOf(scene.state) >= 0) return;
                dropScene();
            }
            media.active(false);
            if (!keep) return;
        }
        if (!scene && navLink.letGo(t)) { setTimeout(tick, 60); return; }
        if (!scene) scene = makeScene();
        const page = scene.page, up = scene.state === 'shown' || scene.state === 'start' || scene.state === 'intro' || scene.state === 'arming';
        media.active(page === 'media');             // (before it is seen too: the album is ready when the start plays)
        if (up && page === 'nav' && t - navAt >= 1000) { navAt = t; nav.poll((o) => { navOut = o; }); }
        scene.update(drawn(d), page === 'media' ? media.now() : null, navOut);
        if (scene.panel) diary.note('display', scene.panel, true);
        { const held = W8.run() < holdTill; scene.show(dec.show && !held, dec.now || held, ends(d), off ? DARK_MS : 0, off && quick); }
    });

    const BUILT_IN = ['bottom', 'redline', 'page_nav', 'page_media', 'page_g', 'page_trip', 'page_power', 'page_temps', 'page_tyres', 'page_empty', 'sign', 'line', 'speed_top', 'art_motion', 'racer_motion', 'lang', 'sky'], HUD_IN = ['redline', 'hud_size', 'hud_y', 'hud_top'];   // a change of these: made again
    /* STOP: BMW's own back on the cluster and the HUD, in the same moment; START: the theme chosen, on both. Kept until pressed again */
    function startStop() { startDue = !s.on; bcStop = false; set('on', !s.on, DRAWN_MS); }
    /* the theme looked at, on the cluster and the HUD; standing in P always with its start animation */
    const same = new ThemeLink('cluster', (id) => T.ORDER.indexOf(id) >= 0);          // one theme with BCS Engine, where it is installed (1.37.0)
    function use(id, theirs) {
        startDue = true; bcStop = false; if (!theirs) same.choose(id);
        if (s.theme !== id) { settings.set('theme', id); log.info('theme ' + id); }
        if (!s.on) settings.set('on', true);
        s = M.clean((k) => settings.get(k));
        // (its code, fonts and pictures are read before the old one goes, so that BMW's own is seen as short as can be between the two)
        kick(); setTimeout(() => { try { warm(id); } catch (e) { log.warn('warm: ' + e.message); } tick(); }, DRAWN_MS);
    }
    /* chosen in BCS Engine: switched to as by a tap here; stopped, it is only the one chosen, and the cluster stays BMW's */
    function sameTheme() {
        if (!agreed() || shut()) return;
        const id = same.poll(); if (!id) return;
        same.take(id); log.info('theme from BCS Engine: ' + id);
        if (s.on) use(id, true); else { set('theme', id); }
    }
    function set(key, value, later) {
        if (s[key] === value) return;
        settings.set(key, value);
        if (key === 'welcome') { settings.set('welcome_off', ''); settings.set('welcome_try', 0); }
        s = M.clean((k) => settings.get(k));
        log.info('set ' + key + ' ' + value);
        if (BUILT_IN.indexOf(key) >= 0 && scene) rebuild = true;
        if (HUD_IN.indexOf(key) >= 0 && hud) hudRebuild = true;
        if (later) { kick(); setTimeout(tick, later); } else { tick(); kick(); }        // (DRAWN_MS: the page answers the tap first, so that drawing it does not stop the animation that follows)
    }

    /* what the centre screen shows of all this: plain values, for this app or through the service's socket */
    function view() {
        const t = page_.tab, raw = t === 'seats', d = car.now(units());
        return {
            dec: dec, hdec: hdec, held: held, bcStop: bcStop, ruler: ruler, moving: d.moving, litres: car.litres, peak: t === 'settings' ? Math.round(car.peak * 100) / 100 : 0, nav: { beside: navLink.beside, guides: navLink.guides }, rev: { may: rev.may(), held: rev.held },
            scene: scene ? { theme: scene.o.theme, state: scene.state, paging: !!scene.paging, page: PAGE_NAME[scene.page], st: scene.status() } : null, hud: hud ? { state: hud.state, st: t === 'hud' ? hud.status() : null } : null,
            log: t === 'start' ? [lastStart && 'Last start ' + lastStart, power.line()].filter(Boolean).concat(diary.lines()) : [],
            raw: raw ? { doors: car.doors ? d.doors : null, belts: d.belts, brake: car.brake(Date.now()), beltsRaw: car.beltsRaw, seatsRaw: car.seatsRaw, doorsRaw: car.doorsRaw } : null,
        };
    }

    let timers = [];
    return {
        start() {
            diary.begin(wakeHead((o.started || 'app started') + ', head unit up ' + Math.round(W8.steady() / 1000) + ' s'));
            car.start(ctx, log);
            timers = [setInterval(tick, TICK_MS), setInterval(guard(sameTheme), 1000)];
            if (agreed()) same.start(s.theme);        // (before that nobody has chosen one: BCS Engine hears nothing)
        },
        tick, view, set, startStop, use: (id) => use(id),
        /* the settings are others now, all at once */
        reload() { s = M.clean((k) => settings.get(k)); rebuild = !!scene; hudRebuild = !!hud; if (agreed() && s.theme !== same.theme) same.start(s.theme); tick(); kick(); },
        agree() { settings.set('agreed', M.AGREED); log.info('disclaimer: agreed'); if (!same.theme) same.start(s.theme); tick(); },
        lockChanged() { if (lock.locked()) { dropScene(); dropHud(); } tick(); },
        licenseChanged() { licAt = 0; tick(); },
        warm(id) { if (!car.now(units()).moving) warm(id); },
        replay() { if (scene) scene.replay(); },
        next() { if (scene) scene.next(); },
        press() { rev.press(); }, release() { rev.release(); },
        resetPeak() { car.peak = 0; touch(); },
        toggleRuler() { if (!car.now(units()).moving) ruler = !ruler; tick(); },
        look(tab, mode) { page_.tab = tab; page_.mode = mode; },
        ahead: () => car.ahead, moving: () => { const d = car.now(units()); return d.fresh && d.moving; },
        busy: () => !!scene && ['start', 'intro', 'closing'].indexOf(scene.state) >= 0 || !!scene && !!scene.paging,
        /* for good: nothing of ours left on the cluster or the HUD */
        close() { gone = true; timers.forEach(clearInterval); clearTimeout(rpmTimer); rev.stop(); dropScene(); dropHud(); navLink.close(); media.stop(); },
    };
}
module.exports = { engine, LICENSE_MS };
