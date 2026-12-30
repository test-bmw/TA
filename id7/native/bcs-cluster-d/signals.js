// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * The car's signals for a service that is no app: kit/runtime/signals.js's watch(), its interfaces from the head unit's own catalogue (as native/bcs-nav-d/early.js). It only listens: subscribe and
 * getValue; no method is called and nothing is set.
 *
 * Not every signal is given to every user of the head unit. What the car has said is written down for each (heard); the ones that never came are asked of the app, which the car does give them (feed()).
 * A service that starts this early may find the car's side not ready: what fails is tried again (TRIES_MS).
 */
const fs = require('fs');
const TRIES_MS = [2000, 5000, 10000, 30000, 60000], STEP_MS = 15000;

/* The interfaces from the head unit's catalogue. It is a big file, read and parsed whole in the busiest seconds: so what is used of it is kept (file), as long as the catalogue is the same.
 * convert: apps/bcs_cluster_theme/someip_schema.js. An interface this car does not have: throws */
function catalogue(from, convert, file, version, log) {
    const st = fs.statSync(from), key = [st.size, Math.round(st.mtime.getTime()), version].join(); let all = null, kept = {}, more = false;
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j.key === key && j.kept) kept = j.kept; } catch (e) { /* the first time */ }
    return {
        get(iface) {
            if (kept[iface] === undefined) { more = true; if (!all) { all = JSON.parse(fs.readFileSync(from, 'utf8')); log('the catalogue of signals is read'); } try { kept[iface] = convert(all, iface); } catch (e) { kept[iface] = null; } }
            if (!kept[iface]) throw new Error('not in this unit');
            return kept[iface];
        },
        /* all that is needed has been asked for */
        done() { all = null; if (more) try { fs.writeFileSync(file + '.tmp', JSON.stringify({ key: key, kept: kept })); fs.renameSync(file + '.tmp', file); } catch (e) { log('signals: ' + e.message); } more = false; },
    };
}

/* someip: the native module; cat: catalogue() */
function signalsOf(someip, cat, log) {
    const subs = [];
    /* the binding locks up when two calls run at once: one at a time, each from a fresh turn. One that never answers holds up the others for STEP_MS only */
    let chain = Promise.resolve();
    const tick = (fn) => {
        const once = () => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('no answer')), STEP_MS); setImmediate(() => { try { Promise.resolve(fn()).then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); } catch (e) { clearTimeout(t); rej(e); } }); });
        const p = chain.then(once, once); chain = p.catch(() => {}); return p;
    };
    const loadConfig = (iface) => cat.get(iface);
    function watch(iface, instance, handlers, l, opts) {
        const res = { iface: iface, available: false, error: null }, names = Object.keys(handlers), sub = { iface: iface, inst: String(instance), handlers: handlers, pollMs: opts && opts.pollMs || 0, heard: {} };
        subs.push(sub);
        let cfg = null, p = null, poll = null;
        try { cfg = loadConfig(iface); } catch (e) { res.error = 'not in this unit'; sub.none = true; return Promise.resolve(res); }
        const has = (f) => (cfg.fields && cfg.fields[f]) || (cfg.events && cfg.events[f]), fields = names.filter(has), ids = Object.keys(cfg.instances || {}), at = ids.indexOf(sub.inst) >= 0 || !ids.length ? sub.inst : ids[0];
        const give = (f, v) => { sub.heard[f] = true; try { handlers[f](v); } catch (e) { log(iface + '.' + f + ': ' + (e.stack || e)); } };
        const fetchAll = () => fields.forEach((f) => { if (cfg.fields && cfg.fields[f] && cfg.fields[f].getter) try { p.getValue(f, 3000).then((v) => give(f, v)).catch(() => {}); } catch (e) { /* the next */ } });
        res.refresh = () => { if (res.available) setImmediate(fetchAll); };
        const open = () => tick(() => someip.buildProxy(cfg, at).then((x) => x.init().then(() => x))).then((x) => {
            p = x;
            return tick(() => { try { return p.subscribeToAvailability((a) => { res.available = !!a; if (a) setImmediate(fetchAll); }); } catch (e) { return null; } }).catch(() => {});
        }).then(() => fields.reduce((q, f) => q.then(() => tick(() => p.subscribe({ name: f, onReceive: (v) => give(f, v) })).catch((e) => log(iface.split('.').pop() + '.' + f + ': ' + e))), Promise.resolve())).then(() => {
            res.error = null; if (p.isAvailable && p.isAvailable()) { res.available = true; fetchAll(); }
            if (sub.pollMs && !poll) poll = setInterval(() => res.refresh(), sub.pollMs);
            return res;
        });
        const attempt = (n) => open().catch((e) => { res.error = String(e && e.message || e); log(iface.split('.').pop() + ': ' + res.error); if (n < TRIES_MS.length) setTimeout(() => attempt(n + 1), TRIES_MS[n]); return res; });
        return attempt(0);
    }
    return {
        watch: watch, loadConfig: loadConfig,
        /* what the car has not said to us so far: [{ iface, inst, fields, pollMs }]. An interface this car does not have is not asked for */
        missing() {
            const by = {};
            subs.forEach((s) => { if (s.none) return; const f = Object.keys(s.handlers).filter((n) => !s.heard[n]); if (!f.length) return; const k = s.iface + '/' + s.inst, o = by[k] || (by[k] = { iface: s.iface, inst: s.inst, fields: [], pollMs: 0 }); f.forEach((n) => { if (o.fields.indexOf(n) < 0) o.fields.push(n); }); if (s.pollMs && (!o.pollMs || s.pollMs < o.pollMs)) o.pollMs = s.pollMs; });
            return Object.keys(by).map((k) => by[k]);
        },
        /* the same from the app: counts only as long as the car does not say it to us itself */
        feed(iface, inst, f, v) { subs.forEach((s) => { if (s.iface === iface && s.inst === String(inst) && !s.heard[f] && Object.prototype.hasOwnProperty.call(s.handlers, f)) try { s.handlers[f](v); } catch (e) { log('from the app: ' + iface + '.' + f + ': ' + e.message); } }); },
        said: () => { const y = [], n = []; subs.forEach((s) => Object.keys(s.handlers).forEach((f) => (s.heard[f] ? y : n).push(f))); return { yes: y, no: n }; },
    };
}
module.exports = { signalsOf, catalogue };
