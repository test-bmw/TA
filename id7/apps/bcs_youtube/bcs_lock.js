// SPDX-License-Identifier: GPL-3.0-or-later
// Modified: app lock disabled.
'use strict';
const LOCK_COMPONENT_ID = 'bcs-remote-lock';
const TAPS_NEEDED = 10;
const TAP_WINDOW_MS = 2000;

class Lock {
    constructor(o) {
        this.dir = o && o.dir;
        this.version = String((o && o.version) || '1');
        this.mem = {};
        this.taps = 0;
        this.tapAt = 0;
    }
    set() {}
    overridden() { return true; }
    wanted() { return false; }
    why() { return ''; }
    tap() { return false; }
}

module.exports = { Lock, LOCK_COMPONENT_ID, TAPS_NEEDED, TAP_WINDOW_MS };
