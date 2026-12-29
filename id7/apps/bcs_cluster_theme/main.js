// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster (iDrive 7): BCS's own themes on the instrument cluster and the head-up display. They are drawn by its engine (engine.js), since 1.39.0 in a service of the car's own
 * (native/bcs-cluster-d) that starts long before any app; this app is its control panel (link.js), and runs the engine itself only where that service is not there. Five pages on the centre screen:
 *   Theme      the themes, each with its picture and its HUD's: a tap switches to it at once; stopped, "Use this theme" puts it on, STOP gives BMW's own back; the HUD
 *   HUD        its size and height, and what it is doing
 *   Use        on and off; which pages the BC button steps through
 *   Start      at unlocking (the welcome) and its animation, STOP, how else to get BMW's own back, the log of the last wakes
 *   Settings   km/h or mph, Celsius or Fahrenheit, PS / hp / kW, the redline, the G-force, how far down it covers
 * First start: the disclaimer. Locked with the BCS Store (store_lock.js), or its license over (license.js): nothing drawn on the cluster, the lock page.
 * Nothing is sent to the car.
 */
const mgu = require('./kit/mgu');
const { setImage } = require('./kit/record');
const zlib = require('zlib');
const BCS_LOGO = require('./bcs_logo');
const M = require('./model');
const T = require('./themes');
const { StoreLock } = require('./store_lock');
const { Link } = require('./link');
const { License, CONTACT } = require('./license');
const QR = require('./kit/qr');
const W8 = require('./welcome');
const { BeltsLive } = require('./belts_live');
const DOOR_NAMES = require('./car').NAMES;

const W = 1600, H = 520;
const APP_VERSION = String(mgu.SPEC.version).split('-')[0];
const LOGO_PID = 2, SHOT_PID = 10, HUD_PID = 11;
const LIT = { literal: true }, LITB = { literal: true, font: 'bold' };
const C = { bg: '#0f0f0f', box: '#1b1b1b', pill: '#262626', text: '#f1f1f1', dim: '#9a9a9a', faint: '#6a6a6a', red: '#d54527', blue: '#136bad', amber: '#ffb020', green: '#39d353' };
const WARM_MS = 400, DRAWN_MS = 90;

process.on('uncaughtException', (e) => { try { mgu.log.error('uncaught', e); } catch (x) { /* nothing left */ } });

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx, env = process.env;
        let s = M.clean((k) => settings.get(k));
        if (settings.get('set') !== M.SET) { settings.set('set', M.SET); settings.set('racer_motion', true); s = M.clean((k) => settings.get(k)); }
        const agreed = () => settings.get('agreed') === M.AGREED;
        const lock = new StoreLock({ dir: ctx.dataDir, log: log, socket: env.BCS_UPDATER_SOCK, version: APP_VERSION, againMs: process.env.BCS_LOCK_AGAIN ? Number(process.env.BCS_LOCK_AGAIN) : undefined });
        /* the license: BCS's word comes with the updater's states the lock reads. Over while the car drives: the gauges stay until it stands */
        let E = null, V = null, qrPage = false, laterDay = '', checking = false;
        const lic = new License({ dir: ctx.dataDir, log: log, socket: env.BCS_UPDATER_SOCK, clock: () => (E && E.ahead() !== null ? Date.now() + E.ahead() : null) });
        { const on = lock.onState.bind(lock); lock.onState = (st) => { try { lic.hear(st); } catch (e) { log.warn('license: ' + e.message); } on(st); }; }
        let mode = lock.locked() ? 'lock' : agreed() ? 'main' : 'risk', tab = 'theme';
        let dirty = true, focusKey = null, viewLoop = null, last = null;
        let asked = false;                         // drawn for a tap, or anything else than the clusters' own steps
        const kick = () => { dirty = asked = true; if (viewLoop && viewLoop.kick) viewLoop.kick(); };
        const touch = () => { dirty = true; };     // something else than a tap changed what the page shows: drawn with the loop's next turn

        /* ---------- the cluster: the engine (engine.js), in the car's own service, or here where that is not there (link.js) ---------- */
        E = new Link({
            settings: settings, log: log, lock: lock, lic: lic, version: APP_VERSION, drawnMs: DRAWN_MS, kick: kick, touch: touch,
            changed: () => { const was = s.theme; s = M.clean((k) => settings.get(k)); if (s.theme !== was) look = null; if (mode === 'risk' && agreed()) mode = 'main'; },
            local: () => ({ signals: ctx.signals, hmiLanguage: ctx.hmiLanguage, dir: ctx.dataDir }), signals: ctx.signals, lang: () => { try { return (ctx.hmiLanguage && ctx.hmiLanguage()) || ''; } catch (e) { return ''; } },
        });
        V = E.view();
        lock.on('change', () => {
            if (lock.locked()) mode = 'lock'; else if (mode === 'lock') mode = agreed() ? 'main' : 'risk';
            E.lockChanged(); kick();
        });

        const guard = (fn) => (a) => { try { fn(a); } catch (e) { log.error('page', e); } };
        let look = null;                           // the theme looked at on the Theme page (null: the one chosen): only looked at, until "Use this theme"
        const nameOf = (id) => (id === M.BMW ? 'BMW\'s own' : T.THEMES[id].name);
        const startStop = () => E.startStop(), set = (key, value) => E.set(key, value), use = (id) => { look = null; E.use(id); kick(); };
        /* a tap on a theme: with ours on the cluster it is switched to at once (1.31.0, the owner's word); stopped, it is only looked at, until "Use this theme".
         * One looked at while standing: its code and fonts are read now, so that it is there sooner when it is used */
        let warmer = null;
        function lookAt(id) { if (s.on) { if (id !== s.theme) use(id); return; } look = id === s.theme ? null : id; clearTimeout(warmer); if (look) warmer = setTimeout(() => { if (look === id) E.warm(id); }, WARM_MS); }

        if (ctx.onPageFocus) ctx.onPageFocus((key) => { if (key !== focusKey) { focusKey = key; dirty = true; } });

        /* ---------- drawing the centre screen ---------- */
        const fit = (cv, str, size, w, opts) => {
            str = String(str || '');
            if (cv.textWidth(str, size, opts) <= w) return str;
            let lo = 0, hi = str.length;
            while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cv.textWidth(str.slice(0, m) + '…', size, opts) <= w) lo = m; else hi = m - 1; }
            return str.slice(0, lo).replace(/\s+$/, '') + '…';
        };
        function paragraph(cv, text, size, maxW) {
            const ls = [];
            String(text).split(/\s+/).forEach((wd) => {
                const t = ls.length ? ls[ls.length - 1] + ' ' + wd : wd;
                if (ls.length && cv.textWidth(t, size, LIT) <= maxW) ls[ls.length - 1] = t; else ls.push(wd);
            });
            return ls;
        }
        let logoSent = false;
        function logo(cv, x, y) {
            if (cv.place && cv.picture) {
                if (!logoSent) { setImage(LOGO_PID, BCS_LOGO.w, BCS_LOGO.h, Buffer.from(BCS_LOGO.rgba, 'base64')); logoSent = true; }
                cv.picture(LOGO_PID, x, y, BCS_LOGO.w, BCS_LOGO.h, 0);
            } else {
                const k = BCS_LOGO.h / 127;
                ['#136bad', '#044375', '#d54527'].forEach((c, i) => {
                    const X = (v) => x + Math.round((v + 56 * i) * k);
                    cv.quad([[X(84), y], [X(136), y], [X(52), y + BCS_LOGO.h], [X(0), y + BCS_LOGO.h]], c);
                });
                cv.text('BCS', x + Math.round(250 * k), y + BCS_LOGO.h - 6, 30, '#ffffff', LITB);
            }
        }
        // the designs' pictures, drawn by the same shaders (tools/cluster_preview): one of each kind kept unpacked
        const shots = {};
        function shot(cv, pid, id, kind, x, y, w, h) {
            const P = require('./previews'), q = P[kind][id];
            const gpu = cv.place && cv.picture;
            if (!gpu && !cv.image) { cv.roundRect(x, y, w, h, 8, '#05070b'); return; }
            if (shots[kind] !== id) { shots[kind] = id; const im = P.unpack(q); setImage(pid, im.w, im.h, im.rgba); }
            if (gpu) cv.picture(pid, x, y, w, h, 10); else cv.image(pid, x, y, w, h);
        }
        const focused = (k) => focusKey === k;
        function button(cv, x, y, w, h, label, key, fn, accent, off) {
            const f = focused(key) && !off;
            cv.roundRect(x, y, w, h, h / 2, f ? '#ffffff' : off ? C.box : accent ? C.red : C.pill);
            cv.text(fit(cv, label, 26, w - 24, LITB), x + w / 2, y + h / 2 + 9, 26, f ? '#0f0f0f' : off ? C.faint : '#ffffff', { literal: true, font: 'bold', align: 'center' });
            if (!off) cv.target(x, y, w, h, () => { fn(); kick(); }, key, h / 2);
        }
        /* tight: each as wide as its name needs, in smaller writing where they do not fit otherwise */
        function segment(cv, key, opts, x, y, w, cur, pick, tight) {
            const h = 56, pad = 5, cw = (w - pad * 2) / opts.length, wide = (z) => opts.map((o) => cv.textWidth(o[1], z, LITB)), px = tight && wide(25).reduce((a, b) => a + b + 20, 0) > w - pad * 2 ? 20 : 25, need = wide(px), room = (w - pad * 2 - need.reduce((a, b) => a + b, 0)) / opts.length;
            const from = (i) => (tight ? need.slice(0, i).reduce((a, b) => a + b + room, 0) : i * cw);
            cv.roundRect(x, y, w, h, h / 2, C.box);
            opts.forEach(([v, label], i) => {
                const k = 'set:' + key + ':' + v, bx = Math.round(x + pad + from(i)), bw = Math.round(from(i + 1) - from(i)), on = v === cur, f = focused(k);
                if (on || f) cv.roundRect(bx, y + pad, bw, h - pad * 2, (h - pad * 2) / 2, f ? '#ffffff' : C.red);
                cv.text(label, bx + bw / 2, y + h / 2 + (px < 25 ? 7 : 9), px, f ? '#0f0f0f' : on ? '#ffffff' : '#cfcfcf', { literal: true, font: on ? 'bold' : undefined, align: 'center' });
                cv.target(bx, y + pad, bw, h - pad * 2, () => { pick(v); kick(); }, k, (h - pad * 2) / 2);
            });
        }
        // a label at the left of w, its switch at the right
        function toggle(cv, key, x, y, w, label, on, fn) {
            const k = 'set:' + key, tw = 84, h = 44, f = focused(k), sx = x + w - tw;
            cv.text(fit(cv, label, 26, w - tw - 20, LIT), x, y + 31, 26, C.text, LIT);
            if (f) cv.roundRect(sx - 6, y - 6, tw + 12, h + 12, (h + 12) / 2, '#ffffff');
            cv.roundRect(sx, y, tw, h, h / 2, on ? C.red : '#3a3a3a');
            cv.circle(on ? sx + tw - h / 2 : sx + h / 2, y + h / 2, h / 2 - 6, '#ffffff');
            cv.target(x - 8, y - 6, w + 16, h + 12, () => { fn(); kick(); }, k, h / 2);
        }
        function header(cv, x0, top) {
            logo(cv, x0, top + 4);
            cv.text('CLUSTER', x0 + BCS_LOGO.w + 14, top + 34, 34, '#ffffff', LITB);
            segment(cv, 'tab', [['theme', 'Theme'], ['hud', 'HUD'], ['use', 'Use'], ['start', 'Start'], ['settings', 'Settings']], x0 + 390, top - 8, 560, tab, (v) => { tab = v; });
            const hl = M.headline(V.dec, V.scene && V.scene.st), up = V.scene && V.scene.state === 'shown';
            const chip = fit(cv, (up ? nameOf(V.scene.theme) + ': ' : 'Cluster: ') + hl[0], 24, W - 40 - 64 - (x0 + 970), LITB);
            const tw = cv.textWidth(chip, 24, LITB), cw = tw + 64, cx = W - 40 - cw;
            cv.roundRect(cx, top - 2, cw, 44, 22, C.box);
            cv.circle(cx + 26, top + 20, 8, hl[1]);
            cv.text(chip, cx + 44, top + 28, 24, '#ffffff', LITB);
        }
        function footer(cv, x0, bottom, note, warn) {
            const vt = 'Developed by BCS · v' + APP_VERSION, vw = cv.textWidth(vt, 20, LIT);
            cv.text(vt, W - 40 - vw, bottom - 19, 20, C.faint, LIT);
            if (note) cv.text(fit(cv, note, 21, W - 80 - vw - x0, LIT), x0, bottom - 19, 21, warn ? C.amber : C.dim, LIT);
        }

        /* the reminder, WARN_DAYS before the license is over: on every page but the lock's, until "Later" (for that day) */
        const today = () => { const t = lic.now(); return t === null ? '' : new Date(t).toISOString().slice(0, 10); };
        const reminds = () => { const n = lic.due(); return n !== null && laterDay !== today() ? n : null; };
        function reminder(cv, x0, y, n) {
            const w = W - 40 - x0, a = 'License ends ' + (n > 1 ? 'in ' + n + ' days' : n === 1 ? 'tomorrow' : 'today') + ' (' + lic.until() + ').';
            cv.roundRect(x0, y, w, 54, 12, '#3a2a08');
            cv.text(a, x0 + 22, y + 36, 26, C.amber, LITB);
            cv.text('Contact BCS Team to renew.', x0 + 38 + cv.textWidth(a, 26, LITB), y + 36, 26, '#ffffff', LIT);
            button(cv, W - 40 - 370, y + 5, 190, 44, 'Show QR', 'lic:qr', () => { qrPage = true; }, true);
            button(cv, W - 40 - 170, y + 5, 155, 44, 'Later', 'lic:later', () => { laterDay = today(); });
        }

        function drawTheme(cv, x0, top, bottom) {
            const n = reminds(), w = 700, ih = n === null ? 262 : 236, y = top + 64 + (n === null ? 0 : 60), rx = x0 + w + 46, rw = W - 40 - rx, id = look || s.theme, up = !!V.scene && V.scene.state === 'shown', now = up ? V.scene.theme : M.BMW, live = s.on && s.theme === id;
            if (n !== null) reminder(cv, x0, top + 56, n);
            // its picture (green frame: that is the one in use), and all of them below; a green dot at the one in use
            cv.roundRect(x0, y, w, ih + 10, 13, live ? C.green : C.box);
            cv.roundRect(x0 + 4, y + 4, w - 8, ih + 2, 10, '#000000');
            shot(cv, SHOT_PID, id, 'cluster', x0 + 5, y + 5, w - 10, ih);
            const cw = Math.floor((w - 20) / 3), ty = y + ih + 20;
            T.ORDER.forEach((t, i) => {
                const k = 'set:theme:' + t, bx = x0 + (i % 3) * (cw + 10), by = ty + Math.floor(i / 3) * 60, f = focused(k), on = t === id, dot = s.on && t === s.theme, name = T.THEMES[t].name;
                cv.roundRect(bx, by, cw, 52, 26, f ? '#ffffff' : on ? C.red : C.box);
                if (dot) cv.circle(bx + 20, by + 26, 6, C.green);
                cv.text(name, bx + cw / 2 + (dot ? 8 : 0), by + 34, name.length > 14 ? 19 : 22, f ? '#0f0f0f' : on ? '#ffffff' : '#cfcfcf', { literal: true, font: 'bold', align: 'center' });
                cv.target(bx, by, cw, 52, () => { lookAt(t); kick(); }, k, 26);
            });
            const f = focused('act:use') && !live, bh = 84;
            cv.roundRect(rx, y, rw, bh, 26, f ? '#ffffff' : live ? C.pill : '#1f8f45');
            cv.text(live ? 'IN USE' : 'USE THIS THEME', rx + rw / 2, y + 44, 36, f ? '#0f0f0f' : '#ffffff', { literal: true, font: 'bold', align: 'center' });
            cv.text(live ? 'Tap another theme to switch to it' : 'Puts ' + nameOf(id) + ' on the cluster and the HUD', rx + rw / 2, y + 71, 21, f ? '#0f0f0f' : '#ffffff', { literal: true, align: 'center' });
            if (!live) cv.target(rx, y, rw, bh, () => { use(id); kick(); }, 'act:use', 26);
            { const b = Math.floor((rw - 16) / 2), no = V.rev.may, on_ = V.rev.held; button(cv, rx, y + 94, b, 54, 'STOP: BMW\'s own back', 'act:start', startStop, true, !s.on);
                // (held down: the revs climb on our gauges; let go: back to the car's own. While it cannot be: why)
                const x = rx + b + 16, foc = focused('act:rev') && !no; cv.roundRect(x, y + 94, b, 54, 27, foc ? '#ffffff' : no ? C.box : on_ ? C.green : C.blue);
                cv.text(fit(cv, no ? 'PRESS TO REV: ' + no.toLowerCase() : on_ ? 'REVVING...' : 'PRESS TO REV', no ? 22 : 26, b - 24, LITB), x + b / 2, y + 94 + 36, no ? 22 : 26, foc || on_ ? '#0f0f0f' : no ? C.faint : '#ffffff', { literal: true, font: 'bold', align: 'center' });
                // (where a press cannot be held, a tap on the touchpad: a few seconds of it)
                if (!no) cv.target(x, y + 94, b, 54, () => { E.press(); setTimeout(() => { E.release(); kick(); }, 4500); kick(); }, 'act:rev', 27, null, (d_) => { if (d_) E.press(); else E.release(); kick(); }); }
            // (two of the themes have something of their own beside the HUD's switch: BLACK UNIT 01 its art still and the end of its speed's scale, POCKET RACER 1989 its road, ID7 M its words' language)
            const bu = id === 'black_unit_01', racer = id === 'pocket_racer', id7m = id === 'id7_m', neon = id === 'neon_coast', half = Math.floor((rw - 40) / 2), r2 = rx + half + 40, oy = y + 162;
            toggle(cv, 'hud', rx, oy, bu || racer || id7m || neon ? half : rw, bu || racer || id7m || neon ? 'Gauges on the HUD' : 'Gauges on the head-up display', s.hud, () => set('hud', !s.hud));
            if (id7m) segment(cv, 'lang', M.CHOICES.lang, r2, oy - 6, half, s.lang, (v) => set('lang', v), true);
            if (racer) toggle(cv, 'racer_motion', r2, oy, half, 'Moving road', s.racer_motion, () => set('racer_motion', !s.racer_motion));
            if (bu || neon) toggle(cv, 'art_motion', r2, oy, half, 'Moving art', s.art_motion, () => set('art_motion', !s.art_motion));
            // the HUD's gauges as they look on the windscreen
            const hh = 174, hw = 312, hy = y + 222, seen = !!(V.hdec.show && V.hud && V.hud.state === 'shown');
            cv.roundRect(rx, hy, hw, hh, 13, seen && live ? C.green : C.box);
            cv.roundRect(rx + 4, hy + 4, hw - 8, hh - 8, 10, '#000000');
            shot(cv, HUD_PID, id, 'hud', rx + 6, hy + 6, hw - 12, hh - 12);
            const tx = rx + hw + 24, tw = W - 40 - tx, say = (yy, a, b, c) => { cv.text(a, tx, yy, 21, C.dim, LIT); cv.text(fit(cv, b, 26, tw, LITB), tx, yy + 31, 26, c, LITB); };
            say(hy + 22, 'On the cluster now', nameOf(now), up ? C.green : C.text);
            say(hy + 80, 'On the HUD now', seen ? 'Gauges' + (V.nav.beside && V.nav.guides ? ' + turn card' : '') : 'BMW\'s own', seen ? C.green : C.text);
            if (bu) { cv.text('Dial to', tx, hy + 138, 21, C.dim, LIT); segment(cv, 'speed_top', M.CHOICES.speed_top, tx + 74, hy + 116, tw - 74, s.speed_top, (v) => set('speed_top', v), true); }
            else if (neon) segment(cv, 'sky', M.CHOICES.sky, tx, hy + 116, tw, s.sky, (v) => set('sky', v), true);
            else say(hy + 138, 'License', lic.until() ? 'to ' + lic.until() : '--', lic.due() !== null ? C.amber : C.text);
            const why = s.on && !V.dec.show ? 'Cluster: ' + V.dec.why : s.on && s.hud && !V.hdec.show ? 'HUD: ' + V.hdec.why : '';
            footer(cv, x0, bottom, why || (!s.on ? (V.bcStop ? 'Stopped with the BC button' : 'Stopped') + ': nothing of ours on the cluster or the HUD, also not while the car starts.' : 'Plays parked and driving, in every driving mode. In P a new theme opens with its start animation.'), !!why);
        }

        function drawHud(cv, x0, top, bottom) {
            const w = 700, h = 392, y = top + 72, rx = x0 + w + 60, rw = W - 40 - rx, id = s.theme;
            cv.roundRect(x0, y, w, h, 13, '#000000');
            const k = s.hud_size / 100, iw = Math.round((w - 16) * k), ih = Math.round((h - 16) * k), lift = Math.round(s.hud_y * 0.5);
            shot(cv, HUD_PID, id, 'hud', x0 + Math.round((w - iw) / 2), y + Math.max(8, h - 8 - ih + lift), iw, ih);
            toggle(cv, 'hud', rx, y + 4, rw, 'Head-up display', s.hud, () => set('hud', !s.hud));
            const line = (yy, name, key, r, text, lx, lw) => {
                cv.text(name, lx, yy, 22, C.dim, LIT);
                keyBtn(cv, lx, yy + 14, 64, 'minus', key + ':less', () => set(key, M.step(r, s[key], -1)), s.hud && s[key] > r.min);
                cv.roundRect(lx + 76, yy + 14, lw - 152, 64, 32, C.box);
                cv.text(text, lx + lw / 2, yy + 57, 28, '#ffffff', { literal: true, font: 'bold', align: 'center' });
                keyBtn(cv, lx + lw - 64, yy + 14, 64, 'plus', key + ':more', () => set(key, M.step(r, s[key], 1)), s.hud && s[key] < r.max);
            };
            const half = Math.floor((rw - 24) / 2);
            line(y + 84, 'Top edge (plus: lower on the windscreen)', 'hud_top', M.HUD.top, String(s.hud_top), rx, rw);
            line(y + 184, 'Size', 'hud_size', M.HUD.size, s.hud_size + ' %', rx, half);
            line(y + 184, 'Higher (below 100 %)', 'hud_y', M.HUD.move, s.hud_y ? String(-s.hud_y) : 'Standard', rx + half + 24, half);
            toggle(cv, 'ruler', rx, y + 284, rw, 'Measuring frame on the HUD', V.ruler, () => E.toggleRuler());
            cv.text(fit(cv, 'Now: ' + M.hudLine(V.hdec, V.hud && V.hud.st), 26, rw, LIT), rx, y + 372, 26, V.hdec.show ? C.text : C.amber, LIT);
            footer(cv, x0, bottom, V.ruler ? 'Set Top edge to the smallest number you can read in full on the windscreen, then turn the frame off.' : 'On and off with the cluster. BMW\'s own speed stays; BCS NAV\'s turn card and arrival time stand small at the bottom right.');
        }

        function drawUse(cv, x0, top, bottom) {
            const colW = 620, rx = x0 + colW + 70, rw = W - 40 - rx;
            const label = (x, y, t) => cv.text(t, x, y, 22, C.dim, LIT);
            let y = top + 92;
            label(x0, y, 'When');
            y += 18;
            toggle(cv, 'on', x0, y, colW, 'Cluster (START / STOP)', s.on, startStop);
            y += 58;
            toggle(cv, 'hud', x0, y, colW, 'Gauges on the head-up display', s.hud, () => set('hud', !s.hud));
            y += 88;
            label(x0, y, 'Theme, parked and driving');
            cv.text(nameOf(s.theme), x0, y + 42, 30, '#ffffff', LITB);
            y += 70;
            label(x0, y, 'License');
            cv.text(lic.until() ? 'to ' + lic.until() : 'The car has not said the date yet', x0, y + 40, 28, lic.due() !== null ? C.amber : C.text, LITB);
            y += 62;
            let ry = top + 92;
            label(rx, ry, 'The BC button steps through (M SPORT: left side, M ROAD: middle)');
            ry += 18;
            const half = Math.floor((rw - 36) / 2);
            [['page_trip', 'Since factory'], ['page_nav', 'BCS NAV map'], ['page_media', 'Music'], ['page_g', 'G-force'], ['page_power', 'Power, torque'], ['page_temps', 'Temperatures'], ['page_tyres', 'Tyres (TPMS)'], ['page_empty', 'Empty']].forEach((q, i) => {
                // (the last one left stays on)
                toggle(cv, q[0], rx + (i % 2) * (half + 36), ry, half, q[1], s[q[0]], () => { if (!s[q[0]] || q[0] === 'page_trip' || M.pagesOf(s).length > 1) set(q[0], !s[q[0]]); });
                if (i % 2) ry += 58;
            });
            ry += 14;
            const up = !!V.scene && V.scene.state === 'shown';
            cv.text('Now: ' + (up ? V.scene.page : 'not shown'), rx, ry + 33, 26, up ? C.text : C.faint, LIT);
            button(cv, W - 40 - 200, ry, 200, 52, 'Next page', 'act:next', () => E.next(), false, !up || M.pagesFor(s).length < 2);
            toggle(cv, 'sign', rx, ry + 66, rw, 'BMW\'s speed limit sign', s.sign, () => set('sign', !s.sign));
            button(cv, x0 + 320, y + 8, 300, 48, 'Doors and belts', 'act:seats', () => { seats = ['Reading...']; tab = 'seats'; seatsOf = 'belts'; const F = require('./find_signals'); F.belts((l) => { seats = l; log.info('seat signals: ' + l.join(' | ').slice(0, 6000)); live.start(); kick(); }); });
            button(cv, x0, y + 8, 300, 48, 'Change themes', 'act:themes', () => { tab = 'theme'; });
            footer(cv, x0, bottom, 'While driving, BMW\'s speedometer and assistance displays behind the theme are covered. If the speed is not read, BMW\'s cluster comes back.', true);
        }

        /* text over the page's width, in as many lines as it needs */
        function wrap(cv, l, size, w, more) { const ls = []; let at = ''; (String(l).match(/[^ ]+ */g) || []).forEach((q) => { if (at && cv.textWidth(at + q, size, LIT) > w) { ls.push(at); at = more + q; } else at += q; }); ls.push(at); return ls; }
        function drawStart(cv, x0, top, bottom) {
            const colW = 640, rx = x0 + colW + 60, rw = W - 40 - rx, y = top + 70, off = String(settings.get('welcome_off') || '');
            toggle(cv, 'welcome', x0, y, colW, 'Our theme when the car wakes (in P)', s.welcome, () => set('welcome', !s.welcome));
            toggle(cv, 'start_anim', x0, y + 58, colW, 'M start and shutdown animation (in P)', s.start_anim, () => set('start_anim', !s.start_anim));
            button(cv, x0, y + 116, 200, 50, 'Play the start', 'act:replay', () => E.replay(), false, !(V.scene && V.scene.state === 'shown'));
            button(cv, x0 + 430, y + 116, 210, 50, 'Find brake signal', 'act:brakes', () => { seats = []; tab = 'seats'; seatsOf = 'brake'; live.start('brake'); });
            button(cv, x0 + 210, y + 116, 210, 50, 'Find wake signals', 'act:wakes', () => { seats = ['Reading...']; tab = 'seats'; seatsOf = 'wake'; const F = require('./find_signals'); F.run((l) => { seats = l; log.info('wake signals: ' + l.join(' | ').slice(0, 6000)); kick(); }, F.WAKE); });
            button(cv, rx, y, rw, 66, s.on ? 'STOP: BMW\'s own back' : 'START', 'act:stop', startStop, s.on);
            ['BMW\'s own also comes back:', 'press the BC button ' + W8.STOP_PRESSES + ' times within ' + W8.STOP_MS / 1000 + ' s', 'by itself, if the app or the head unit stops'].forEach((l, i) => cv.text(fit(cv, l, 22, rw, LIT), rx, y + 98 + i * 30, 22, i ? C.text : C.dim, LIT));
            cv.text('The last wakes (seconds after waking)', x0, y + 204, 22, C.dim, LIT);
            const room = Math.floor((bottom - 44 - (y + 208)) / 25), ls = [];
            V.log.forEach((l) => wrap(cv, l, 19, W - 40 - x0, '    ').forEach((q) => ls.push(q)));
            ls.slice(0, room).forEach((l, i) => cv.text(l, x0, y + 232 + i * 25, 19, C.text, LIT));
            footer(cv, x0, bottom, off && !s.welcome ? 'Turned itself off: ' + off + '.' : !s.on ? 'Stopped: BMW\'s own cluster, also when the car wakes.' : 'Before the speed is read: only when the car says P after waking, or was left standing in P; engine off.', !!off && !s.welcome);
        }

        /* DEV: what this car calls its belts and seats, for a photo */
        let seats = [], seatsOf = 'belts';
        const live = new BeltsLive({ log: log, changed: () => { if (tab === 'seats') kick(); } });
        const liveOff = () => { if (live.on && (tab !== 'seats' || seatsOf === 'wake' || mode !== 'main')) live.stop(); };
        function drawSeats(cv, x0, top, bottom) {
            cv.text(seatsOf === 'brake' ? 'Standing, engine on: press and release the brake three times, then send a photo of this page' : seatsOf === 'belts' ? 'Please send two photos of this page: driver\'s belt open, and closed' : 'This car\'s signals: please send a photo of this page', x0, top + 92, 24, C.amber, LIT);
            const belts = seatsOf === 'belts';
            if (belts) toggle(cv, 'lhd', W - 40 - 420, top + 62, 420, 'Driver sits on the left', s.lhd, () => set('lhd', !s.lhd));
            const ls = [], w_ = V.raw || {}, D = w_.doors ? w_.doors.map((q, i) => (q ? DOOR_NAMES[i] : '')).filter(Boolean).join(', ') || 'all closed' : 'nothing heard yet';
            const raw = (v) => (v ? JSON.stringify(v).replace(/["{}]/g, '').replace(/,/g, ', ').slice(0, 420) : 'nothing heard yet'), now_ = w_.belts;
            if (belts) ['Belts now: ' + (now_ ? now_.map((v, i) => DOOR_NAMES[i].replace(' DOOR', '').toLowerCase() + ' ' + (v === 1 ? 'fastened' : v === 2 ? 'OPEN' : v === 0 ? 'empty' : '?')).join(', ') : 'not known'), 'CDS2 belts:  ' + raw(w_.beltsRaw), 'CDS2 seats:  ' + raw(w_.seatsRaw), 'Doors now: ' + D + (w_.doorsRaw ? '   ' + raw(w_.doorsRaw) : '')].forEach((t) => wrap(cv, t, 21, W - 40 - x0, '    ').forEach((q) => ls.push(q)));
            if (seatsOf === 'brake') ls.push('Brake lights now (measured from the speed): ' + ((b) => (b === true ? 'ON' : b === false ? 'off' : 'not known'))(w_.brake));
            if (seatsOf !== 'wake') live.lines().forEach((l) => wrap(cv, l, 21, W - 40 - x0, '    ').forEach((q) => ls.push(q)));
            seats.forEach((l) => wrap(cv, l, 21, W - 40 - x0, '    ').forEach((q) => ls.push(q)));
            const room = Math.floor((bottom - 44 - (top + 128)) / 27);
            ls.slice(0, room).forEach((l, i) => cv.text(l, x0, top + 128 + i * 27, 21, C.text, LIT));
            footer(cv, x0, bottom, ls.length > room ? (ls.length - room) + ' more lines are in the log.' : belts ? 'Only listens. Green: fastened, red: open; a seat the car says nothing clear of stays an outline.' : 'Reads the names only. Nothing is sent.', ls.length > room);
        }

        function keyBtn(cv, x, y, sz, sym, k, fn, on) {
            const f = focused(k), col = f ? '#0f0f0f' : on ? '#ffffff' : C.faint, cx = x + sz / 2, cy = y + sz / 2, a = sz * 0.2, t = 5;
            cv.roundRect(x, y, sz, sz, sz / 2, f ? '#ffffff' : on ? C.pill : C.box);
            cv.fillRect(Math.round(cx - a), Math.round(cy - t / 2), Math.round(2 * a), t, col);
            if (sym === 'prev' || sym === 'next') {
                const q = sym === 'prev' ? -1 : 1, b = sz * 0.17;
                cv.fillRect(Math.round(cx - a), Math.round(cy - a), Math.round(2 * a) + 1, Math.round(2 * a) + 1, f ? '#ffffff' : C.pill);
                [-1, 1].forEach((v) => cv.quad([[cx - q * b * 0.6 - 2.5, cy + v * b], [cx + q * b * 0.6 - 2.5, cy], [cx + q * b * 0.6 + 2.5, cy], [cx - q * b * 0.6 + 2.5, cy + v * b]], col));
            }
            if (sym === 'plus') cv.fillRect(Math.round(cx - t / 2), Math.round(cy - a), t, Math.round(2 * a), col);
            if (on) cv.target(x, y, sz, sz, () => { fn(); kick(); }, k, sz / 2);
        }
        function drawSettings(cv, x0, top, bottom) {
            const colW = 600, rx = x0 + colW + 80, rw = W - 40 - rx;
            const label = (x, y, t) => cv.text(t, x, y, 22, C.dim, LIT);
            let y = top + 92;
            [['speed', 'Speed'], ['temp', 'Temperature'], ['power', 'Power']].forEach((q) => {
                label(x0, y, q[1]);
                segment(cv, q[0], M.CHOICES[q[0]], x0, y + 12, colW, s[q[0]], (v) => set(q[0], v));
                y += 86;
            });
            label(x0, y, 'Fuel tank size (for the fuel gauge)');
            keyBtn(cv, x0, y + 12, 56, 'minus', 'tank:less', () => set('tank', M.step(M.TANK, s.tank, -1)), s.tank > M.TANK.min);
            cv.roundRect(x0 + 72, y + 12, 200, 56, 28, C.box);
            cv.text(s.tank + ' L', x0 + 172, y + 50, 28, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            keyBtn(cv, x0 + 288, y + 12, 56, 'plus', 'tank:more', () => set('tank', M.step(M.TANK, s.tank, 1)), s.tank < M.TANK.max);
            cv.text(V.litres === null ? 'Not given by the car' : 'Now ' + V.litres + ' L', x0 + 368, y + 50, 24, C.dim, LIT);
            toggle(cv, 'line', x0, y + 82, colW, 'Bottom line as the mockup', s.line, () => set('line', !s.line));
            let ry = top + 92;
            label(rx, ry, 'Redline (the rev counter turns red here)');
            keyBtn(cv, rx, ry + 12, 64, 'minus', 'red:less', () => set('redline', M.redlineStep(s.redline, -1)), s.redline > M.REDLINE.min);
            cv.roundRect(rx + 80, ry + 12, 260, 64, 32, C.box);
            cv.text(s.redline + ' rpm', rx + 210, ry + 55, 30, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            keyBtn(cv, rx + 356, ry + 12, 64, 'plus', 'red:more', () => set('redline', M.redlineStep(s.redline, 1)), s.redline < M.REDLINE.max);
            ry += 104;
            label(rx, ry, 'G-force');
            toggle(cv, 'g_flip', rx, ry + 18, rw, 'Swap left and right', s.g_flip, () => set('g_flip', !s.g_flip));
            ry += 84;
            cv.text('Peak ' + V.peak.toFixed(2) + ' g', rx, ry + 33, 26, C.text, LIT);
            button(cv, W - 40 - 200, ry, 200, 52, 'Reset peak', 'act:peak', () => E.resetPeak(), false, !V.peak);
            ry += 86;
            label(rx, ry, 'Cover the bottom (BMW\'s dials)');
            keyBtn(cv, rx, ry + 12, 60, 'minus', 'bottom:less', () => set('bottom', M.bottomStep(s.bottom, -1)), s.bottom > T.BOTTOM.min);
            const off = (s.bottom - T.BOTTOM.def) / T.BOTTOM.step;
            cv.text(off ? (off > 0 ? '+' : '') + off : 'Standard', rx + 150, ry + 52, 28, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            keyBtn(cv, rx + 240, ry + 12, 60, 'plus', 'bottom:more', () => set('bottom', M.bottomStep(s.bottom, 1)), s.bottom < T.BOTTOM.max);
            // what the cluster would not draw, for a photo
            const st = V.scene && V.scene.st, miss = st ? st.missing : [];
            footer(cv, x0, bottom, miss.length ? 'Not drawn: ' + miss.join(', ') : st && st.state === 'shown' ? 'Cluster: all ' + st.parts + ' parts drawn.' : 'Car: the units your BMW is set to.', !!miss.length);
        }

        function drawRisk(cv, x0, top, bottom) {
            const mid = (x0 + W) / 2;
            logo(cv, Math.round(mid - BCS_LOGO.w / 2), top);
            cv.text('Before you start', mid, top + 86, 34, C.amber, { literal: true, font: 'bold', align: 'center' });
            paragraph(cv, M.DISCLAIMER, 26, W - x0 - 160).slice(0, 7).forEach((l, i) => cv.text(l, mid, top + 136 + i * 36, 26, '#ffffff', { literal: true, align: 'center' }));
            const by = Math.min(bottom - 90, top + 136 + 7 * 36 + 10);
            if (!cv.own) { cv.text('Agreeing needs the touchscreen', mid, by + 40, 24, C.dim, { literal: true, align: 'center' }); return; }
            button(cv, mid - 330, by, 300, 72, 'I agree', 'risk:ok', () => { E.agree(); mode = lock.locked() ? 'lock' : 'main'; }, true);
            button(cv, mid + 30, by, 300, 72, 'Exit', 'risk:exit', () => { Promise.resolve(ui.close('VIEW')).catch((e) => log.warn('exit: ' + e)); });
        }

        function drawLock(cv, x0, top) {
            const mid = (x0 + W) / 2, lx = Math.round(mid - BCS_LOGO.w / 2), ly = top + 20;
            logo(cv, lx, ly);
            // (10 taps on the logo: the Store's own one-time technician unlock, bcs_lock.js)
            cv.target(lx - 20, ly - 20, BCS_LOGO.w + 40, BCS_LOGO.h + 40, () => { if (lock.tap()) { mode = agreed() ? 'main' : 'risk'; E.tick(); } kick(); }, 'lock:logo', 12);
            const cx = mid, cy = top + 190;
            cv.arc(cx, cy - 30, 34, 46, -90, 90, C.amber);
            cv.roundRect(cx - 62, cy - 30, 124, 96, 16, C.amber);
            cv.circle(cx, cy + 12, 12, C.bg);
            cv.text(lock.text('BCS CLUSTER')[0], mid, cy + 128, 38, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            cv.text(lock.text('BCS CLUSTER')[1], mid, cy + 174, 26, C.dim, { literal: true, align: 'center' });
        }

        /* the license over, or turned off by BCS; also the reminder's "Show QR" (back: a button) */
        function drawLicense(cv, x0, top, bottom) {
            const over = V.held, qs = 390, qx = W - 40 - qs - 20, qy = top + 46, colW = qx - x0 - 70, y = top;
            logo(cv, x0, top + 4); cv.text('CLUSTER', x0 + BCS_LOGO.w + 14, top + 34, 34, '#ffffff', LITB);
            if (over) { const cx = x0 + 34, cy = y + 128; cv.arc(cx, cy - 14, 17, 24, -90, 90, C.amber); cv.roundRect(cx - 32, cy - 14, 64, 50, 9, C.amber); cv.circle(cx, cy + 10, 7, C.bg); }
            cv.text(over ? lic.why() : 'License renewal', x0 + (over ? 92 : 0), y + 148, 50, '#ffffff', LITB);
            cv.text('Please contact BCS Team for the license renewal', x0, y + 216, 31, '#ffffff', LIT);
            cv.text(fit(cv, over ? 'All cluster themes and head-up gauges are off. BMW\'s own cluster is back.' : 'The themes play on until the license ends.', 24, colW, LIT), x0, y + 256, 24, C.dim, LIT);
            [['Car code', lic.code || 'Open the BCS Store once'], ['Chassis number', lic.vin ? '...' + lic.vin.slice(-6) : 'Not read yet'], [over && !lic.s.off ? 'License ended' : 'License', over && lic.s.off ? 'Deactivated' : (over ? '' : 'to ') + lic.until()]].forEach((q, i) => {
                const ry = y + 288 + i * 56, v = fit(cv, q[1], 27, colW - 260, LITB);
                cv.roundRect(x0, ry, colW, 48, 10, C.box); cv.text(q[0], x0 + 20, ry + 32, 23, C.dim, LIT);
                cv.text(v, x0 + colW - 20 - cv.textWidth(v, 27, LITB), ry + 33, 27, i === 2 ? C.amber : '#ffffff', LITB);
            });
            if (over) { button(cv, x0, y + 466, 260, 54, checking ? 'Checking...' : 'Check again', 'lic:check', () => { checking = true; lic.check((st) => { lock.onState(st); }, () => { checking = false; kick(); }); }, true, checking); cv.text('after BCS has renewed it, with the car online', x0 + 282, y + 501, 22, C.dim, LIT); }
            else button(cv, x0, y + 466, 260, 54, 'Back', 'lic:back', () => { qrPage = false; });
            cv.roundRect(qx - 10, qy - 10, qs + 20, qs + 20, 18, '#ffffff');
            const code = QR.encode(CONTACT), m = Math.floor(qs / (code.length + 2)), o = Math.floor((qs - code.length * m) / 2);
            code.forEach((row, i) => { for (let c = 0; c < row.length;) { if (!row[c]) { c++; continue; } let e = c; while (e < row.length && row[e]) e++; cv.fillRect(qx + o + c * m, qy + o + i * m, (e - c) * m, m, '#000000'); c = e; } });
            cv.text('Scan to contact BCS Team', qx + qs / 2, qy + qs + 44, 28, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            footer(cv, x0, bottom, over ? 'Themes come back by themselves once ' + (lic.s.off ? 'BCS activates this car' : 'the license is renewed') + '. Your settings are kept.' : '');
        }

        /* the pages that only show a state are drawn again when it changed, not every second: drawing takes time from the gauges */
        let seenAs = '';
        const looksLike = () => { V = E.view(); return JSON.stringify([mode, tab, V, lic.until(), lic.due(), lic.code, lic.vin, reminds()]); };
        const LIVE = { seats: 1, start: 1, settings: 1 };

        function render() {
            // (where the engine runs in this app: while the cluster's gauges open or close or a page moves, the centre screen keeps its picture: drawing it takes time from them; a tap is answered at once)
            if (last && !asked && (!dirty || E.busy())) return ui.image('VIEW_GFX', last);
            dirty = asked = false; E.look(tab, mode); V = E.view();
            const cv = ctx.canvas(W, H).clear(C.bg);
            const pl = cv.place, tx = pl && pl.touchX !== undefined ? pl.touchX : 84;
            const x0 = Math.max(60, pl && pl.scale ? Math.ceil((tx - (pl.ox || 0)) / pl.scale) + 40 : 130);   // right of the HMI's back column
            const top = cv.own ? 24 : 48, bottom = H + (cv.own ? cv.extra || 0 : 0);
            if (mode === 'lock') drawLock(cv, x0, top);
            else if (V.held || qrPage) drawLicense(cv, x0, top, bottom);
            else if (mode === 'risk') drawRisk(cv, x0, top, bottom);
            else { header(cv, x0, top); (tab === 'use' ? drawUse : tab === 'hud' ? drawHud : tab === 'settings' ? drawSettings : tab === 'seats' ? drawSeats : tab === 'start' ? drawStart : drawTheme)(cv, x0, top, bottom); }
            last = cv;
            return ui.image('VIEW_GFX', cv);
        }
        setInterval(guard(liveOff), 500);
        setInterval(guard(() => { const q = looksLike(); if (q !== seenAs || (LIVE[tab] && mode === 'main' && !V.held)) { seenAs = q; dirty = true; } }), 1000);
        E.start(); lock.start();
        viewLoop = ctx.loop('VIEW', 4, render);
        log.info('BCS CLUSTER ' + APP_VERSION + ' started: ' + JSON.stringify(s) + (agreed() ? '' : ' (disclaimer not agreed yet)'));
    },
});
