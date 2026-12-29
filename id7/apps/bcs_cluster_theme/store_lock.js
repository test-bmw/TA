// SPDX-License-Identifier: GPL-3.0-or-later
// Modified: store/remote lock check bypassed.
'use strict';
const EventEmitter = require('events');
const { Lock } = require('./bcs_lock.js');

const OWN_SOCK = '/dev/shm/bcs-updater/updater.sock';
const UPDATER_SOCK = '/dev/shm/mgu-updater/updater.sock';
const FEED_BASE = '';

function feedOf() { return null; }
function hasStore() { return true; }
function verdict() { return { open: true, why: '' }; }

class StoreLock extends EventEmitter {
    constructor(o) {
        super();
        this.o = o || {};
        this.lock = new Lock({ dir: this.o.dir, version: this.o.version });
        this.was = 'open';
    }
    start() {}
    stop() {}
    locked() { return false; }
    text() { return ['', '']; }
    tap() { return false; }
    onState() {}
}

module.exports = { StoreLock, feedOf, hasStore, verdict, FEED_BASE, UPDATER_SOCK, OWN_SOCK };
