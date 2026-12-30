// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* One theme for BCS Cluster and BCS Engine (the same file in both). Each app says its own in memory, /dev/shm/bcs-theme-<app>-<its user>.json:
 *   {"theme":"anya","at":123456}      at: when the owner chose it, on the car's running clock (0: not since the car started)
 * and reads the other's: the later choice counts; as old as ours, BCS Cluster's does. The other app missing, a broken file, no way to write: this app
 * goes on alone and says nothing. Only these names are read, no links, never more than a line. */
const fs = require('fs'), path = require('path');
const DIR = process.env.BCS_THEME_DIR || '/dev/shm', OTHER = { cluster: 'engine', engine: 'cluster' }, MAX = 200;
const now = () => { const t = process.hrtime(); return Math.round(t[0] * 1000 + t[1] / 1e6); };

class ThemeLink {
    /* me: 'cluster' or 'engine'; knows(id): a theme this app has */
    constructor(me, knows, dir) { this.me = me; this.knows = knows; this.dir = dir || DIR; this.file = path.join(this.dir, 'bcs-theme-' + me + '-' + (process.getuid ? process.getuid() : 0) + '.json'); this.like = new RegExp('^bcs-theme-' + OTHER[me] + '-\\d+\\.json$'); this.at = 0; this.theme = null; this.there = false; }
    _read(file) {
        try {
            const s = fs.lstatSync(file); if (!s.isFile() || s.size > MAX) return null;
            const j = JSON.parse(fs.readFileSync(file, 'utf8'));
            return j && typeof j.theme === 'string' && typeof j.at === 'number' && j.at >= 0 && j.at <= now() + 1000 ? { theme: j.theme, at: j.at } : null;
        } catch (e) { return null; }
    }
    _say() {
        const tmp = this.file + '.new';
        try { try { fs.unlinkSync(tmp); } catch (e) { /* none */ } fs.writeFileSync(tmp, JSON.stringify({ theme: this.theme, at: this.at }) + '\n', { flag: 'wx', mode: 0o644 }); fs.chmodSync(tmp, 0o644); fs.renameSync(tmp, this.file); return true; } catch (e) { return false; }
    }
    /* the theme this app starts with */
    start(id) { const was = this._read(this.file); this.theme = id; this.at = was && was.theme === id ? was.at : 0; this._say(); }
    /* the owner chose it here */
    choose(id) { this.theme = id; this.at = Math.max(now(), this.at + 1); this._say(); }
    /* the theme chosen in the other app since, or null. take(id) once it is on */
    poll() {
        let best = null;
        try { fs.readdirSync(this.dir).forEach((n) => { if (!this.like.test(n)) return; const q = this._read(path.join(this.dir, n)); if (q && (!best || q.at > best.at)) best = q; }); } catch (e) { best = null; }
        this.there = !!best;
        if (!best || best.theme === this.theme || !this.knows(best.theme) || best.at < this.at || (best.at === this.at && this.me === 'cluster')) return null;
        this.next = best; return best.theme;
    }
    take(id) { this.theme = id; if (this.next && this.next.theme === id) this.at = this.next.at; this._say(); }
}
module.exports = { ThemeLink };
