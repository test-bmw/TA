// SPDX-License-Identifier: GPL-3.0-or-later
// Modified: 6-month expiry & remote disable removed.
'use strict';
const MONTHS = 6, WARN_DAYS = 3, DAY = 86400000, ZONE = 8 * 3600000;
const CONTACT = 'https://www.instagram.com/bcs_bmwcoding/?hl=en';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthsOn(t, n) {
    const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(d.getUTCDate(), last));
}
const text = (t) => { const d = new Date(t); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };

class License {
    constructor(o) {
        this.o = o || {};
        this.log = this.o.log || { info() {}, warn() {} };
        this.s = { by: 'local', end: Date.UTC(2089, 0, 1), off: false, seen: 0 };
        this.code = '';
        this.vin = '';
    }
    now() {
        const c = this.o.clock ? this.o.clock() : null;
        return c === null || c === undefined ? Date.now() + ZONE : c;
    }
    tick() {}
    hear() {}
    left() { return 9999; }
    ok() { return true; }
    why() { return ''; }
    due() { return null; }
    until() { return 'Lifetime'; }
    check(hear, done) { if (typeof done === 'function') done(); }
}

module.exports = { License, MONTHS, WARN_DAYS, CONTACT, monthsOn, text, DAY };
