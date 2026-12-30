// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Engine's looks: Default, and one for each of BCS Cluster's themes, by the same ids (theme_link.js keeps the two apps alike). */
const T = {
    bcs: { name: 'Default', num: 'saira7', ink: '#ffffff', dim: '#a5adb6', acc: '#4fb4ea', ac2: '#136bad', hot: '#ff5a36', pan: '#15181cf0', edge: '#38414b', off: '#2a3037', bg: '#07080a', cut: 'slant', tint: ['#4fb4ea', '#dfe9f2'], warm: '#ff7a52' },
    msport: { name: 'M Sport', num: 'mich', ink: '#ffffff', dim: '#b2c8ec', acc: '#4b93ff', ac2: '#0b55d9', hot: '#ff3030', pan: '#041331ee', edge: '#1f5fd0', off: '#143468', bg: '#01040c', cut: 'slant', tint: ['#2f7dff', '#ff2020'], warm: '#ff4a4a' },
    mroad: { name: 'M Road', num: 'mich', ink: '#ffffff', dim: '#aecbea', acc: '#35c4ff', ac2: '#0a63d8', hot: '#ff3a48', pan: '#03122aee', edge: '#1b7fae', off: '#12365c', bg: '#01050c', cut: 'chev', tint: ['#35c4ff', '#ff2f3a'], warm: '#ff5a64' },
    id7_m: { name: 'ID7 M', num: 'mich', ink: '#ffffff', dim: '#adb2b7', acc: '#f2f4f5', ac2: '#6d747b', hot: '#ff3a2c', pan: '#0c0d0eee', edge: '#4a4f54', off: '#2b2f33', bg: '#000000', cut: 'round', tint: ['#ffffff', '#ff2a1c'], warm: '#9fb7c9' },
    black_unit_01: { name: 'Black Unit 01', num: 'saira7', ink: '#f6f1ea', dim: '#d0c6bc', acc: '#ff3b2f', ac2: '#a3150f', hot: '#ffb02e', pan: '#141313f2', edge: '#57504c', off: '#3a3431', bg: '#0a0909', cut: 'plate', tint: ['#ff4a30', '#ffb060'], warm: '#ffb060', full: 'r', home: 'rh', war: true },
    pocket_racer: { name: 'Pocket Racer 1989', num: 'dig', ink: '#092f0b', dim: '#1d4a15', acc: '#092f0b', ac2: '#24500f', hot: '#092f0b', pan: '#c7f439', edge: '#092f0b', off: '#8ebb12', bg: '#c7f439', cut: 'pixel', tint: null, warm: '#24500f', pix: true },
    anya: { name: 'Pink Racer Anya', num: 'mich', ink: '#ffffff', dim: '#ffb8de', acc: '#ff3fae', ac2: '#b0126d', hot: '#ffe45c', pan: '#1c0614ee', edge: '#a82a76', off: '#4c1536', bg: '#0a0207', cut: 'hex', tint: ['#ff3fae', '#4a7bff'], warm: '#8fa8ff', full: 'a', home: 'ah' },
    neon_coast: { name: 'Neon Coast', num: 'mich', ink: '#ffffff', dim: '#e3c4f0', acc: '#ff4fb8', ac2: '#7a2fd0', hot: '#ff8a3c', pan: '#12062aee', edge: '#a23fae', off: '#3a1a58', bg: '#080312', cut: 'slant', tint: ['#35d6ff', '#ff3fa4'], warm: '#35d6ff', home: 'nc_car', coast: true },
};
Object.keys(T).forEach((k) => { T[k].id = k; });
const pick = (choice) => T[choice] || T.bcs;
module.exports = { T, pick };
