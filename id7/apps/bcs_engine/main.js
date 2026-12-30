// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Engine (iDrive 7): a control screen for the engine in BCS Cluster's looks. pages.js draws, machine.js is the car, art.js the pictures.
 * The exhaust flap, the engine map and xDrive are three switches in Settings, off as installed; switching one on takes two presses. Hidden, the app
 * draws nothing and reads nothing. The pages lie one under the other (pager.js); the theme is one with BCS Cluster's (theme_link.js). Locked with the BCS Store (store_lock.js). BMW's BC button and its warnings are not touched. */
const mgu = require('./kit/mgu');
const { Art } = require('./art');
const { Pages, NAMES } = require('./pages');
const { Machine } = require('./machine');
const { StoreLock } = require('./store_lock');
const { Pager } = require('./pager');
const { ThemeLink } = require('./theme_link');
const themes = require('./themes');
/* the choices as installed: nothing that sends is on. (Not in app.json: BMW's own settings list would show them without the second press.) */
const FIRST = { theme: 'bcs', flap: 'off', tuner: 'off', xdrive: 'off', hold: 'on', closeLimit: '4000', driveLink: 'off', motion: true, temp: 'c', demo: false, agreed: 0 };
const W = 1600, H = 520, VERSION = String(mgu.SPEC.version).split('-')[0], AGREED = 1, ASK_MS = 6000, HOLD_MS = 1500, SLOW_MS = 33, THEME_MS = 1000;

process.on('uncaughtException', (e) => { try { mgu.log.error('uncaught', e); } catch (x) { /* nothing left */ } });

mgu.run({
    async start(ctx) {
        const { ui, log, display } = ctx, env = process.env;
        const settings = { get: (k) => { const v = ctx.settings.get(k); return v === undefined ? FIRST[k] : v; }, set: (k, v) => ctx.settings.set(k, v), onChange: (fn) => ctx.settings.onChange(fn) };
        const lock = new StoreLock({ dir: ctx.dataDir, log, socket: env.BCS_UPDATER_SOCK, version: VERSION, againMs: env.BCS_LOCK_AGAIN ? Number(env.BCS_LOCK_AGAIN) : undefined });
        const art = new Art(display, log), m = new Machine(Object.assign({}, ctx, { settings }));
        const pager = new Pager(NAMES.length), link = new ThemeLink('engine', (id) => !!themes.T[id]);
        let last = 0, drawn = 0, loop = null, th = themes.pick(settings.get('theme')), themeAt = 0, askTimer = null, holdTimer = null, burbleTimer = null;
        const kick = () => { drawn = 0; if (loop && loop.kick) loop.kick(); };
        const agreed = () => settings.get('agreed') === AGREED, open = () => !lock.locked() && agreed();
        const front = () => m.show(open() && ui.isVisible('VIEW') ? NAMES[pager.page] : null);
        const letGo = () => { clearTimeout(holdTimer); pages.hold = null; };
        const go = (i) => { const n = Math.max(0, Math.min(NAMES.length - 1, i)); if (n === pager.page) { kick(); return false; } pager.page = n; letGo(); ask(null); pages.slide = null; front(); kick(); return true; };
        const run = (what, p) => { kick(); Promise.resolve(p).catch((e) => log.error(what, e)).then(kick); };
        const ask = (k) => { clearTimeout(askTimer); pages.ask = k; if (k) askTimer = setTimeout(() => { pages.ask = null; kick(); }, ASK_MS); kick(); };
        /* a second press on the same thing within ASK_MS */
        const twice = (k, fn) => { if (pages.ask === k) { ask(null); fn(); } else ask(k); };
        const pages = new Pages({ art, go, set: (k) => settings.get(k), version: VERSION, act: {
            flap: (k) => run('flap', m.flap(k)), map: (n) => run('map', m.map(n)), cooling: () => run('cooling', m.cooling()),
            // the slider rests a moment before it is sent
            burbles: (v) => { clearTimeout(burbleTimer); burbleTimer = setTimeout(() => run('burbles', Promise.resolve(m.burbles(v)).then(() => { pages.slide = null; })), 900); kick(); },
            tuner: (k) => twice('tuner:' + k, () => settings.set('tuner', k)),
            theme: (id) => { link.choose(id); settings.set('theme', id); },
            // (a finger that moved away from it wanted to scroll)
            hold: (down) => { clearTimeout(holdTimer); if (down) holdTimer = setTimeout(() => { pages.hold = null; if (!display.dragging) run('xdrive', m.xdrive()); }, HOLD_MS); kick(); },
            toggle: (k) => {
                const v = settings.get(k);
                if (k === 'tuner') { if (v !== 'off') settings.set(k, 'off'); else go(2); }
                else if (k === 'flap' || k === 'xdrive') { if (v !== 'on') twice('on:' + k, () => settings.set(k, 'on')); else if (k === 'flap') run('flap off', m.handBack().then(() => settings.set(k, 'off'))); else settings.set(k, 'off'); }
                else settings.set(k, k === 'temp' ? (v === 'f' ? 'c' : 'f') : k === 'motion' ? v === false : v !== true);
            },
        } });
        settings.onChange((k) => { if (k === 'theme') themeAt = 0; else if (k !== 'agreed') run('setting ' + k, m.set(k).then(front)); kick(); });
        lock.on('change', (on) => { run('lock', m.lock(on).then(front)); });

        const render = () => {
            const now = Date.now(), quick = pager.held || Math.abs(pager.page - pager.pos) > .002;
            if (now - themeAt > THEME_MS) { themeAt = now; const id = link.poll(); if (id) { settings.set('theme', id); link.take(id); } const t = themes.pick(settings.get('theme')); if (t !== th) { th = t; log.info('look: ' + t.id); drawn = 0; } }
            if (!quick && now - drawn < SLOW_MS - 4) return undefined;               // 30 a second is enough while nothing slides
            const dt = Math.min(.1, (now - (last || now)) / 1000); last = drawn = now;
            const slides = pager.step(dt);
            const cv = ctx.canvas(W, H).clear(th.bg), s = { th, page: pager.page, shown: pager.pos, now, dt, link: link.there, hist: m.hist, motion: settings.get('motion') !== false, demo: !!m.demo };
            art.begin(cv); void cv.extra;                                               // (the page reaches down to the screen's edge)
            let more = slides;
            if (lock.locked()) { const t = lock.text('BCS ENGINE'); pages.plate(cv, s, t[0], t.slice(1), null, { logo: () => { if (lock.tap()) kick(); } }); }
            else if (!agreed()) pages.plate(cv, s, 'Before you start', ['The exhaust flap, the engine map and xDrive can be changed from here.', 'They are off. You switch them on in Settings, at your own risk.', 'Set up while parked. Use rear-wheel drive in closed areas only.', 'Not a BMW product.'], 'I understand', { logo: () => {}, go: () => { settings.set('agreed', AGREED); front(); kick(); } });
            else { cv.scroll = true; more = pages.draw(cv, Object.assign(s, { v: m.view() })) || more; }
            const sent = ui.image('VIEW_GFX', cv);
            return Promise.resolve(sent).then(() => { art.end(); if ((more || art.waiting) && loop && loop.kick) setImmediate(() => { if (loop.kick) loop.kick(); }); });
        };
        loop = ctx.loop('VIEW', 10, render);

        /* the finger pulls the pages up and down; the knob turns them one by one (pushed aside it goes to the page's own buttons) */
        ctx.onScroll((dy) => { if (!open()) return false; letGo(); if (!display.dragging) { go(pager.page + Math.sign(dy)); return true; } pager.move(dy); kick(); return true; });
        ctx.onTouch((phase) => { if (phase === 3 && pager.held) go(pager.end()); return false; });               // (the kit's onScrollEnd is not called on a page)
        if (ctx.onBack) ctx.onBack(() => open() && go(0));                                // on the car's page: BMW's own back
        if (ctx.onLayout) ctx.onLayout(kick);
        ui.onVisible((n) => { if (n === 'VIEW') { pager.held = false; letGo(); themeAt = 0; front(); kick(); } });
        link.start(th.id); lock.start(); if (lock.locked()) m.shut = true;
        await m.start(); front();
        log.info('BCS Engine ' + VERSION + ', look ' + th.id + ', flap ' + settings.get('flap') + ', tuner ' + settings.get('tuner') + ', xDrive ' + settings.get('xdrive'));
    },
});
