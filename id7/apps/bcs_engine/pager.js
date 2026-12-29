// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The pages lie one under the other: the finger pulls them, letting go settles on one. pos: what shows (2.5: half way from page 2 to 3). */
const SPAN = 600, FAR = .16, OVER = .14;
class Pager {
    constructor(n) { this.n = n; this.page = 0; this.pos = 0; this.held = false; this.v = 0; this.pull = 0; }
    /* the finger moved up by dy (of the screen's 600) */
    move(dy) { if (!this.held) this.pull = 0; this.held = true; this.pull += dy / SPAN; this.v = this.v * .6 + dy * .4; const to = this.pos + dy / SPAN; this.pos = Math.max(this.page - 1, Math.min(this.page + 1, Math.max(-OVER, Math.min(this.n - 1 + OVER, to < 0 || to > this.n - 1 ? this.pos + dy / SPAN / 3 : to)))); return true; }
    /* let go: the page to show now, by what this finger did (the page may still be sliding in from the pull before) */
    end() { const d = this.pull, go = Math.abs(d) > FAR || (Math.abs(this.v) > 9 && Math.abs(d) > .03); this.held = false; this.v = 0; return Math.max(0, Math.min(this.n - 1, this.page + (go ? Math.sign(d) : 0))); }
    /* one frame on; true while it moves */
    step(dt) { if (this.held) return true; const d = this.page - this.pos; if (Math.abs(d) < .002) { this.pos = this.page; return false; } this.pos += d * (1 - Math.exp(-dt * 11)); return true; }
}
module.exports = { Pager };
