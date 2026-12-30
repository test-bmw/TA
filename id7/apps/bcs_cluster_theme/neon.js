// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's NEON COAST theme (1.38.0), after the simulator the owner approved on 2026-12-27 (tools/neon_coast): a car on a coast road from sunset into a neon night. All drawing is BCS's own.
 *
 *   scene    sky (two times of day), sun, town, sea and wet road: one shader, one picture look each (SCENE_FS)
 *   things   ONE mesh: hotels, boat, palms, helicopter, gulls, traffic, the car, its lights, smoke. Each a flat piece the vertex shader puts where it is (THINGS_VS), a single look for a pixel. Drawn far to
 *            near: palms and hotels keep their places in the row, and which of them stands there changes as the row moves on
 *   dials    the speed left, the revs right: glass, so the scene goes on behind them (DIAL_FS)
 *   Drive    what moves, from here, 60 times a second while it drives, 30 standing: the way driven, the hour, the camera, smoke. Nothing of it touches the readings: they go as in every theme
 *
 * The way driven, brake lights, side force, revs and gear are the car's own. Traffic, helicopter and the hour of day are scenery and say nothing about the road: "Moving art" off stops all of it.
 * It also stops for anything urgent (pocket.js alert()): an open door, a belt, heat, BMW showing something of its own.
 * BMW's belt and airbag lamps, its gear window and its speed limit sign stay free (msport.js); round its parking brake lamp the scene goes over into the dark, on both sides alike.
 */
const fs = require('fs'), path = require('path');
const S = require('./shaders'), MS = require('./msport'), MR = require('./mroad'), PT = require('./parts'), PK = require('./pocket'), CARS = require('./car');
const A = require('./art_neon');
const SIGN = MS.SIGN, LAMPS = MS.LAMPS, GEAR = MS.GEAR, LINE = MS.LINE, f1 = MR.f1, v2 = (a) => `vec2(${a.map(f1).join(', ')})`, v4 = (a) => `vec4(${a.map(f1).join(', ')})`;
const L = [345, 352], R = [1575, 352], RADIUS = 268, HZ = 476, ART_H = 650, STRIP = 640;
const FIT = { k: 1, x: 0, y: 0 }, SOFT = 1, FONTS = ['mrnum', 'nctext', 'mstext', 'text'], P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw;\n';
/* the page of the BC button stands between the dials, over the scene; the phone's map in the same place */
const PANEL = { x: 660, y: 68, w: 600, h: 320, cut: 24, lean: 38 }, IN = { x: 668, y: 76, w: 584, h: 304 };
const left = () => ({ x: IN.x, y: IN.y, w: IN.w, h: IN.h });
/* mroad.js's pages, made for a place of its own, moved into the panel */
const K = 0.86, MINE = /^(scene|panel|rail|hex2?|shift2?|dash|tach|figL|fig[RH]|sign|speed|unit|state|x1000|gear.*|foot[LMR]|b_.*)$/;
const place = (name, r) => {
    if (MINE.test(name) || name === 'ground') return Object.assign({ u: [r.x, r.y, r.w, r.h] }, r);
    if (name === 'pips') return { x: Math.round(960 + (r.x - 960) * 0.7), y: 366, w: Math.round(r.w * 0.7), h: 14, u: [r.x, r.y, r.w, r.h] };
    const x = Math.round(960 + (r.x - 960) * K), y = Math.round(84 + (r.y - 150) * K); return { x: x, y: y, w: Math.round(r.w * K), h: Math.round(r.h * K), u: [r.x, r.y, r.w, r.h] };
};
const scaleOf = (name) => (MINE.test(name) ? 1 : K);

/* ---------- its writing: Russo One, for the shared pages' figures too (they ask by M ROAD's name) ---------- */
let own = null;
function fonts() {
    if (own) return own; const F = require('./scene').fonts(), out = {};
    [['mrnum', 'ncnum'], ['ncnum', 'ncnum'], ['nctext', 'nctext'], ['mstext', 'mstext'], ['text', 'text']].forEach((k) => Object.defineProperty(out, k[0], { enumerable: true, get: () => F[k[1]] }));
    return (own = out);
}
const FONT = Object.assign({ ncnum: MR.FONT.mrnum, nctext: MR.FONT.mstext }, MR.FONT);

/* ---------- the dials' scales ---------- */
const TOP = { 'km/h': [330, 30], mph: [220, 20] }, topOf = (unit) => TOP[unit === 'mph' ? 'mph' : 'km/h'];
const speedPart = (v, unit) => (v === null || v === undefined || isNaN(v) ? 0 : Math.round(Math.max(0, Math.min(1, v / topOf(unit)[0])) * 10000) / 10000);
const ARC = { L: [-177, 54], R: [-130, 130] };
const at = (k, t, r) => { const a = (ARC[k][0] + (ARC[k][1] - ARC[k][0]) * t) * Math.PI / 180; return [r * Math.sin(a), -r * Math.cos(a)]; };

/* ---------- the scene ---------- */
/* what scene and things share: where the panel, BMW's places and the hood's shade cut them. c is premultiplied */
const OPEN = `uniform float u_start;
uniform float u_none;
uniform float u_nav;
uniform float u_sign;
void open_(vec2 p, inout vec3 c, inout float a) {
    c *= mix(0.12, 1.0, smoothstep(-10.0, 150.0, p.y));
    { vec2 b = max(abs(vec2(abs(p.x - 960.0) - 914.0, p.y - 237.5)) - vec2(34.0, 34.5), 0.0); c *= smoothstep(2.0, 120.0, length(b)); }
    float x = abs(p.x - 960.0) - ${f1(PANEL.w / 2)}, y = p.y - ${f1(PANEL.y)}, d = max(max(max(-y, y - ${f1(PANEL.h)}), (x + ${f1(PANEL.lean)} * (y - ${f1(PANEL.cut)}) / ${f1(PANEL.h - PANEL.cut)}) * 0.992), (x - y + ${f1(PANEL.cut)}) * 0.707);
    float k = 1.0 - u_nav * (1.0 - u_none) * clamp(-d - 1.0, 0.0, 1.0);
    if (u_sign > 0.5) k *= clamp(length(p - ${v2([SIGN.x, SIGN.y])}) - ${f1(SIGN.r - 0.5)}, 0.0, 1.0);
    // (at its own start the scene comes before the gauges; else with them)
    k *= u_live * max(smoothstep(0.0, 0.5, u_rev), smoothstep(0.05, 0.7, u_start) * step(0.001, u_start)); c *= k; a *= k;
}
`;
/* u_cam: right, down, turn, size. From the panel to the scene's own pixels, and back */
const CAM = `uniform vec4 u_cam;
uniform vec4 u_go;
`;
const SHUT = 'if (u_rev <= 0.0) { if (u_start <= 0.0) { gl_FragColor = vec4(0.0); return; } }';
const SCENE_FS = S.HEAD + CAM + OPEN + `uniform sampler2D u_sky;
uniform sampler2D u_city;
uniform sampler2D u_land;
void main() {
    ${SHUT}
    ${P}    float n = u_go.w, t = u_go.z; vec2 q = p - vec2(960.0, ${f1(HZ)}) - u_cam.xy; q = vec2(q.x + q.y * u_cam.z, q.y - q.x * u_cam.z) / u_cam.w; vec2 w = q + vec2(960.0, ${f1(HZ)}); vec3 c; float a = 1.0;
    if (q.y < 0.0) {
        vec2 z = vec2(w.x / 1920.0, clamp(w.y, 1.0, 494.0) / 992.0); c = mix(texture2D(u_sky, z).rgb, texture2D(u_sky, z + vec2(0.0, 0.5)).rgb, n);
        // the sun, its light and its rays; it goes under as the night comes
        vec2 s = w - vec2(820.0, mix(396.0, 540.0, n)); float d = length(s), g = 1.0 - 0.8 * n, e = atan(s.y, s.x), f = exp(-d / 95.0);
        c += vec3(1.0, 0.46, 0.34) * f * 0.62 * g + vec3(1.0, 0.55, 0.40) * g * 0.11 * smoothstep(0.35, 1.0, sin(e * 7.0 + t * 0.14) * sin(e * 4.0 - t * 0.09 + 1.0)) * smoothstep(520.0, 80.0, d) * step(70.0, d);
        c = mix(c, mix(vec3(1.0, 0.95, 0.62), vec3(1.0, 0.55, 0.38), sat((s.y + 76.0) / 152.0)), clamp(77.0 - d, 0.0, 1.0));
        // the town, darker at night, its lights brighter
        vec2 k = vec2((w.x - 436.0) / 1064.0, (w.y - ${f1(HZ - 200)}) / 400.0);
        if (k.x > 0.0 && k.x < 1.0 && k.y > 0.002) { vec4 b = texture2D(u_city, k); c = mix(c, vec3(0.0), b.a) + b.rgb * (1.0 - 0.45 * n); c += texture2D(u_city, k + vec2(0.0, 0.5)).rgb * (0.62 + 0.75 * n); }
        c += vec3(1.0, 0.75, 0.70) * 0.32 * g * exp(-abs(s.y) / 1.6) * smoothstep(330.0, 40.0, abs(s.x));        // (the streak in the lens)
    } else {
        float y = min(q.y, 165.0), am = 0.6 + y * 0.028; c = texture2D(u_land, vec2(w.x / 1920.0, (y + 0.5) / 336.0)).rgb * (1.0 - 0.5 * n) + vec3(0.0, 0.0, 0.03) * n;
        // the lights in the wet road, trembling as it goes by
        float x = w.x - 560.0 - am * (sin(y * 0.25 - t * 3.0 - u_go.y * 0.35) + 0.6 * sin(y * 0.105 + t * 1.8 + u_go.y * 0.21)); if (x > 1.0 && x < 799.0) c += texture2D(u_land, vec2(x / 1920.0, (y + 168.5) / 336.0)).rgb * (0.80 + 0.25 * n);
        // the sun on the sea
        float r = y / 82.0; if (r < 1.0) c += vec3(1.0, 0.62, 0.42) * (0.55 - 0.45 * r) * (1.0 - n) * smoothstep(0.35, 0.75, 0.5 + 0.5 * sin(y * 2.1 - t * 2.0)) * smoothstep(1.0, 0.7, abs(w.x - 770.0 + y * 1.75) / ((12.0 + y * 0.72) * (1.0 + 0.4 * sin(t * 3.0 + y * 0.7))));
        // the lane marks
        float z = 510.0 / max(q.y, 1.0), l = abs(abs(w.x - 960.0) - 651.0 / z), m = mod(z + u_go.y, 9.0); c = mix(c, vec3(1.0, 0.88, 0.955), 0.85 * sat(1.15 - z / 60.0) * clamp((40.0 / z - l) * 0.7, 0.0, 1.0) * smoothstep(0.0, 0.05 * z, m - 2.6) * smoothstep(0.0, 0.05 * z, 6.2 - m));
    }
    // speed: light drawn into lines
    if (u_cam.w > 1.058 && u_cam.w < 1.2) { vec2 o = (p - vec2(960.0, 426.0)) * vec2(1.0, 1.6); float r = length(o), e = atan(o.y, o.x) * 8.0, i = floor(e), h = fract(sin(i * 12.9898) * 43758.5453), v = fract(r / 640.0 - t * (1.3 + h) + h * 7.0); c += mix(vec3(0.20, 0.84, 1.0), vec3(1.0, 0.32, 0.72), step(0.5, h)) * smoothstep(1.058, 1.10, u_cam.w) * 0.42 * smoothstep(0.80, 0.94, v) * smoothstep(1.0, 0.985, v) * smoothstep(0.10, 0.0, abs(fract(e) - 0.5)) * smoothstep(200.0, 460.0, r); }
    c = min(c, vec3(1.0)); open_(p, c, a); gl_FragColor = vec4(c, a);
}`;

/* ---------- the things ---------- */
/* a corner: a_position: across (-0.5 to 0.5), up (0 to 1), its number; a_normal: the side, the kind; a_texcoord: across and down its picture */
const KIND = { palm: 0, inn: 1, boat: 2, heli: 3, gull: 4, other: 5, shade: 6, car: 7, lamp: 8, flame: 9, puff: 10, plate: 11, near: 12 }, PUFFS = 26;
function geometry() {
    const p = [], n = [], u = [], ix = [], add = (kind, i, side) => { const o = p.length / 3; [[-0.5, 1], [0.5, 1], [-0.5, 0], [0.5, 0]].forEach((c) => { p.push(c[0], c[1], i); n.push(side, kind, 0); u.push(c[0] + 0.5, 1 - c[1]); }); ix.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); };
    add(KIND.heli, 0, 0); for (let i = 0; i < 7; i++) add(KIND.gull, i, 0);
    for (let i = 5; i >= 0; i--) add(KIND.inn, i, 1); add(KIND.boat, 0, 0);
    for (let i = 8; i >= 0; i--) { add(KIND.palm, i, -1); add(KIND.palm, i, 1); }
    [0, 1].forEach((i) => { add(KIND.other, i, 0); add(KIND.lamp, i + 2, -1); add(KIND.lamp, i + 2, 1); });
    add(KIND.near, 0, 0); add(KIND.shade, 0, 0); add(KIND.car, 0, 0); add(KIND.plate, 0, 0); [0, 1].forEach((i) => { add(KIND.lamp, i, i ? 1 : -1); [0, 1].forEach((k) => add(KIND.flame, k, i ? 1 : -1)); });
    for (let i = 0; i < PUFFS; i++) add(KIND.puff, i, i % 2 ? 1 : -1);
    return { positions: p, normals: n, texcoords: u, indices: ix };
}
const TW = A.at.things[2], TH = A.at.things[3], cell = (n) => { const q = A.on.things[n]; return v4([q[0] + 0.5, q[1] + 0.5, q[2] - 1, q[3] - 1]); };
/* u_go: the way of the rows, of the lane marks, seconds, night. u_me: the car: aside, bob, turn, how big. u_fx: brake, flames, smoke, how far the start has brought it. u_tr: the two cars': how far, signed by the lane, and which */
const THINGS_VS = `precision highp float;
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
${CAM}uniform vec4 u_me;
uniform vec4 u_fx;
uniform vec4 u_tr;
uniform float u_start;
varying vec2 v_t;
varying vec3 v_s;
varying vec4 v_k;
float hash(float i) { return fract(sin(i * 12.9898 + 4.1) * 43758.5453); }
void main() {
    float i = a_position.z, side = a_normal.x, kind = a_normal.y, t = u_go.z, w = 1.0, n = u_go.w, solid = 1.0, free = 0.0; vec2 c = a_position.xy, p = vec2(960.0, -900.0); vec4 cell = ${cell('glow')}, k = vec4(1.0);
    if (kind < 0.5) {
        float way = u_go.x + 6.0, z = i * 15.0 - mod(way, 15.0) + 13.0 + (side > 0.0 ? 4.0 : 0.0), id = mod(i + floor(way / 15.0), 2.0), h = 5900.0 / z; k *= clamp((130.0 - z) / 45.0, 0.0, 1.0) * step(8.2, z); cell = z > 42.0 ? mix(${cell('far0')}, ${cell('far1')}, id) : mix(${cell('palm0')}, ${cell('palm1')}, id);
        p = vec2(960.0 + side * (6400.0 / z + 22.0) + side * c.x * h * 0.7826 + c.y * h * (0.02 * sin(t * 1.1 + i * 2.0) + 0.012 * (u_cam.w - 1.035) * 20.0 * sin(t * 5.0 + i)), ${f1(HZ)} + 1250.0 / z - c.y * h);
    } else if (kind < 1.5) {
        float len = 30.0, o = mod(u_go.x, 90.0), z0 = i * len - mod(o, len) + 4.0, id = mod(i + floor(o / len), 3.0), z = max(z0 + 27.0 * (0.5 - c.x), 7.5); w = z; k *= clamp((165.0 - z0) / 50.0, 0.0, 1.0); k.rgb *= 1.0 + 0.15 * n;
        cell = z0 > 46.0 ? (id < 0.5 ? ${cell('inf0')} : id < 1.5 ? ${cell('inf1')} : ${cell('inf2')}) : (id < 0.5 ? ${cell('inn0')} : id < 1.5 ? ${cell('inn1')} : ${cell('inn2')}); p = vec2(960.0 + 9000.0 / z, ${f1(HZ)} + (1250.0 - 5200.0 * c.y) / z);
    } else if (kind < 2.5) { float r = -0.05 + 0.03 * sin(t * 5.0); vec2 q = vec2(c.x * 168.0, (0.5 - c.y) * 45.0); p = vec2(738.0 + 66.0 * sin(t * 0.23), 486.0 + 1.5 * sin(t * 5.0)) + vec2(q.x - q.y * r, q.y + q.x * r); cell = ${cell('boat')}; }
    else if (kind < 3.5) { p = vec2(1420.0 - mod(t * 24.0, 1000.0) - c.x * 164.0, 258.0 + 8.0 * sin(t * 0.7) + (0.5 - c.y) * 59.0 - c.x * 8.0); cell = ${cell('heli')}; }
    else if (kind < 4.5) { p = vec2(mod(t * 26.0 + i * 26.0 + mod(i, 2.0) * 14.0, 1300.0) + 330.0 + c.x * 22.0, 236.0 + abs(i - 3.0) * 11.0 + 9.0 * sin(t * 0.5 + i) + (0.5 - c.y) * 22.0 * (0.35 + 0.75 * sin(t * 7.0 + i * 1.3))); cell = ${cell('gull')}; }
    else if (kind < 5.5 || (kind > 7.5 && kind < 8.5 && i > 1.5)) {
        float first = kind < 5.5 ? step(i, 0.5) : step(i, 2.5), s = mix(u_tr.y, u_tr.x, first), id = mix(u_tr.w, u_tr.z, first), z = max(abs(s), 5.0), h = 2700.0 / z; vec2 o = vec2(960.0 + sign(s) * 3300.0 / z, ${f1(HZ)} + 1250.0 / z); k *= clamp((135.0 - abs(s)) / 40.0, 0.0, 1.0) * step(5.5, abs(s));
        if (kind < 5.5) { p = o + vec2(c.x * h, -(c.y * 0.625 - 0.025) * h); cell = id < 0.5 ? ${cell('other0')} : id < 1.5 ? ${cell('other1')} : ${cell('other2')}; k.rgb *= 1.0 - 0.35 * n; }
        else { p = o + vec2(side * 0.31 * h, -0.27 * h) + vec2(c.x, 0.5 - c.y) * h * 0.4; k = vec4(1.0, 0.12, 0.22, 1.0) * 0.6 * k.a; solid = 0.0; }
    } else {
        // the car, and what hangs on it: from the middle of its foot; not moved by the camera
        float big = u_me.w, l; vec2 q; free = 1.0;
        if (kind < 6.5) { q = vec2(c.x * 380.0, (0.5 - c.y) * 40.0); k = vec4(0.0, 0.0, 0.0, 0.95); }
        else if (kind < 7.5) { q = vec2(c.x * 322.0, -c.y * 183.0); cell = ${cell('car')}; }
        else if (kind < 8.5) { q = vec2(side * 105.0, -104.0) + vec2(c.x, 0.5 - c.y) * (80.0 + 70.0 * u_fx.x); k = vec4(1.0, 0.09, 0.22, 1.0) * (0.24 + 0.76 * u_fx.x); solid = 0.0; }
        else if (kind < 9.5) { float f = u_fx.y * (0.75 + 0.25 * sin(t * 71.0 + i * 2.0 + side)); q = vec2(side * (i < 0.5 ? 87.0 : 60.0), -29.0) + vec2(c.x, 0.5 - c.y) * 56.0 * f; k = vec4(0.55, 0.62, 1.0, 1.0) * f; solid = 0.0; }
        else if (kind > 10.5) { q = vec2(c.x * 48.0, -95.0 + (0.5 - c.y) * 10.2); cell = ${cell('logo')}; }
        else { float h = hash(i), g = hash(i + 40.0), f = fract(t * 0.62 + i / ${f1(PUFFS)}), r = (15.0 + 24.0 * h + 116.0 * f) * 2.0; q = vec2(side * (118.0 + 22.0 * h + (18.0 + 130.0 * g) * f), 6.0 - (14.0 + 105.0 * h) * f) + mat2(cos(i + f), sin(i + f), -sin(i + f), cos(i + f)) * vec2(c.x, 0.5 - c.y) * r; k = vec4(0.72 * u_fx.z * sin(3.14159 * min(1.0, f + 0.12))); k *= step(0.01, u_fx.z); cell = ${cell('smoke')}; }
        l = (kind > 9.5 && kind < 10.5) || kind < 6.5 ? 0.0 : u_me.z; q *= big; p = vec2(960.0 + u_me.x, 627.0 + u_me.y) + vec2(q.x - q.y * l, q.y + q.x * l); if (kind > 5.5 && kind < 6.5) p.y = 628.0 + q.y; k *= step(0.01, u_fx.w);
        // (at its start a helicopter crosses close by)
        if (kind > 11.5) { float e = smoothstep(0.1, 1.9, u_start), z = mix(2.2, 4.6, e); p = vec2(mix(1750.0, 60.0, e) - c.x * 205.0 * z, mix(150.0, 300.0, e) + (0.5 - c.y) * 73.6 * z); cell = ${cell('heli')}; k = vec4(step(0.05, u_start) * step(u_start, 2.1)); }
    }
    if (free < 0.5) { vec2 q = (p - vec2(960.0, ${f1(HZ)})) * u_cam.w; p = vec2(960.0, ${f1(HZ)}) + u_cam.xy + vec2(q.x - q.y * u_cam.z, q.y + q.x * u_cam.z); }
    v_t = (cell.xy + a_texcoord * cell.zw) / ${v2([TW, TH])}; v_s = vec3(p * w, w); v_k = vec4(k.rgb, k.a * solid);        // (v_s: divided again, so straight on the panel whatever the depth)
    gl_Position = u_mvp * vec4(p.x - 960.0, ${f1(ART_H / 2)} - p.y, 0.0, 1.0) * w;
}`;
const THINGS_FS = `precision highp float;
uniform sampler2D u_tex;
uniform float u_live;
uniform float u_rev;
varying vec2 v_t;
varying vec3 v_s;
varying vec4 v_k;
${OPEN}void main() {
    ${SHUT}
    vec4 t = texture2D(u_tex, v_t); vec3 c = t.rgb * v_k.rgb; float a = t.a * v_k.a; open_(v_s.xy / v_s.z, c, a); gl_FragColor = vec4(c, a);
}`;

/* ---------- the dials ---------- */
const HEAD = S.HEAD + `void ov(inout vec3 c, inout float a, vec3 k, float m) { m = sat(m); c = mix(c, k, m); a = m + a * (1.0 - m); }
void add(inout vec3 c, inout float a, vec3 k, float m) { c += k * m; a = max(a, m * 0.6); }
`;
/* u_kind 0 the speed, 1 the revs. u_n figures, u_small steps between two */
const DIAL_FS = HEAD + `uniform sampler2D u_tex;
uniform float u_rpm;
uniform float u_kind;
uniform float u_n;
uniform float u_small;
uniform float u_red;
uniform float u_shift;
uniform float u_flash;
vec3 way(float t) { return u_kind < 0.5 ? mix(mix(vec3(0.16, 0.78, 1.0), vec3(0.75, 0.30, 1.0), sat(t / 0.55)), vec3(1.0, 0.31, 0.72), sat((t - 0.55) / 0.45)) : mix(mix(mix(vec3(0.16, 0.78, 1.0), vec3(0.88, 0.30, 0.85), sat(t / 0.52)), vec3(1.0, 0.54, 0.24), sat((t - 0.52) / 0.14)), vec3(1.0, 0.08, 0.17), sat((t - 0.66) / max(u_red - 0.66, 0.05))); }
void main() {
    if (u_rev <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 q = (v_uv - 0.5) * u_rect.zw; float r = length(q); if (r > 299.0) { gl_FragColor = vec4(0.0); return; }
    float g = atan(q.x, -q.y) * 57.29578, a0 = mix(-177.0, -130.0, u_kind), a1 = mix(54.0, 130.0, u_kind), t = (g - a0) / (a1 - a0), px = (a1 - a0) / 57.29578 * r; vec3 c = vec3(0.0); float a = 0.0;
    // the glass, the rim's light round it
    float d = r - 268.0; add(c, a, vec3(0.70, 0.22, 1.0), 0.62 * exp(-max(d, 0.0) / 9.0) * step(0.0, d) * smoothstep(299.0, 285.0, r));
    float e = sat((r - 60.0) / 208.0); ov(c, a, mix(vec3(0.035, 0.014, 0.09), vec3(0.20, 0.06, 0.33), smoothstep(0.55, 1.0, e)), aa(d) * mix(0.90, 0.68, smoothstep(0.5, 1.0, e)));
    if (r < 140.0) {
        // the hub: an evening of its own, palms in it
        float in_ = aa(r - 137.0), y = (q.y + 135.0) / 145.0; ov(c, a, vec3(0.03, 0.01, 0.06), in_ * 0.70); ov(c, a, mix(vec3(0.23, 0.06, 0.34), vec3(0.49, 0.12, 0.45), sat(y / 0.75)), in_ * smoothstep(1.0, 0.62, y) * 0.9);
        vec2 z = vec2(abs(q.x - mix(-55.0, 0.0, u_kind)) - 48.0 * u_kind, q.y + 118.0) / vec2(112.0, 142.0) + vec2(0.5, 0.0); if (z.x > 0.0 && z.x < 1.0 && z.y > 0.0 && z.y < 0.9) ov(c, a, vec3(0.055, 0.015, 0.11), texture2D(u_tex, (${v2([1368, 0])} + z * ${v2([90, 116])}) / ${v2([TW, TH])}).a * in_ * smoothstep(0.86, 0.55, z.y));
    }
    vec3 hot = vec3(1.0, 0.16, 0.24); float over = u_shift * u_flash * u_kind;
    ov(c, a, mix(vec3(1.0, 0.36, 0.74), vec3(1.0, 0.74, 0.86), 0.5 + 0.5 * cos(g / 57.29578)), aa(abs(r - 139.0) - 2.0));
    // the rim: a glass tube over chrome
    float l = 0.5 + 0.5 * cos((g - 40.0) / 28.6479), m = 0.5 + 0.5 * cos((g - 200.0) / 57.29578); ov(c, a, vec3(0.43 + 0.40 * l + 0.17 * m, 0.16 + 0.47 * l, 0.67 + 0.33 * l), aa(abs(r - 264.0) - 6.0)); ov(c, a, vec3(1.0, 0.82, 1.0), aa(abs(r - 269.0) - 1.0)); ov(c, a, vec3(1.0, 0.78, 1.0), aa(abs(r - 257.5) - 0.8) * 0.8);
    // the scale: fine teeth all along, bright up to the value; the marks
    float on = step(0.0, t) * step(t, 1.0), lit = on * step(t, u_rpm) * step(0.002, u_rpm), f = abs(fract((g - a0) + 0.5) - 0.5) / 57.29578 * r; vec3 k = way(t); if (r > 180.0) {
        ov(c, a, k, on * aa(abs(r - 247.0) - 7.0) * aa(f - 0.8) * 0.40); ov(c, a, k, lit * aa(abs(r - 241.0) - 13.0) * mix(0.34, 1.0, aa(f - 1.6))); ov(c, a, mix(k, vec3(1.0), 0.45), lit * aa(abs(r - 264.0) - 5.0) * 0.80);
        float h = abs(fract(t * u_n + 0.5) - 0.5) / u_n * px, j = abs(fract(t * u_n * u_small + 0.5) - 0.5) / (u_n * u_small) * px, ends = step(-0.004, t) * step(t, 1.004); ov(c, a, vec3(1.0), ends * aa(max(j - 1.0, max(239.0 - r, r - 252.0))) * 0.70); ov(c, a, vec3(1.0), ends * aa(max(h - 2.0, max(224.0 - r, r - 252.0))));
        // the hand's end
        float v = abs(t - u_rpm) * px, w = length(vec2(v, r - 246.0)); add(c, a, way(u_rpm), 0.85 * exp(-w * w / 420.0)); ov(c, a, vec3(1.0), aa(max(v - 2.5, max(216.0 - r, r - 266.0))));
        ov(c, a, hot, over * aa(abs(r - 264.0) - 8.0) * 0.85); ov(c, a, vec3(1.0, 0.90, 0.90), over * aa(abs(r - 264.0) - 2.0));
    }
    add(c, a, hot, over * 0.45 * exp(-abs(r - 266.0) / 9.0));
    // it opens like a fan, from the head
    float o = fract(g / 360.0 + 1.0), s = sat((u_rev * 1.7 - o) * 40.0); c = min(c, vec3(1.0)); a = max(a, max(c.r, max(c.g, c.b)) * 0.0 + a); c *= s * u_live; gl_FragColor = vec4(c, sat(a) * s * u_live);
}`;

/* ---------- the middle: sign, gear, shift lights, the page's panel ---------- */
const SIGN_AT = { x: 670, y: 96, w: 560, h: 140 }, HEX = [960, 300], HEX2 = [960, 410], SMALL = 0.50;
const SIGN_FS = HEAD + `uniform sampler2D u_tex;
uniform float u_start;
uniform float u_page;
float hash(float i) { return fract(sin(i * 91.7 + 3.3) * 43758.5453); }
void main() {
    if (u_rev <= 0.0) { if (u_start < 1.6) { gl_FragColor = vec4(0.0); return; } }
    // each tube flickers and catches in its own time (at its start); else it is on
    vec2 q = v_uv * u_rect.zw; float u = q.x + 0.14 * (q.y - 63.0), i = u < 268.0 ? floor((u - 47.0) / 51.5) : 4.0 + floor((u - 283.0) / 51.5), s = u_start - 1.7 - 0.75 * hash(i), on = u_start <= 0.0 ? smoothstep(0.55, 0.9, u_rev) : s > 0.3 ? 1.0 : s > 0.0 ? step(0.62, fract(s * 9.0)) : 0.0, there = u_start > 0.0 ? smoothstep(1.6, 1.8, u_start) : smoothstep(0.3, 0.6, u_rev);
    vec4 c = mix(texture2D(u_tex, vec2(v_uv.x, v_uv.y * 0.5)), texture2D(u_tex, vec2(v_uv.x, 0.5 + v_uv.y * 0.5)), on);
    float l = 235.0 * (u_start > 0.0 ? smoothstep(2.2, 2.9, u_start) : on), d = length(vec2(max(abs(q.x - 290.0) - l, 0.0), q.y - 118.0)); vec3 k = (vec3(0.16, 0.80, 1.0) * (0.75 * exp(-d / 3.2) + 0.25 * exp(-d / 9.0)) + vec3(1.0) * aa(d - 1.0)) * step(1.0, l);
    c.rgb = min(c.rgb + k, vec3(1.0)); c.a = max(c.a, max(k.r, max(k.g, k.b)) * 0.6); gl_FragColor = c * u_live * u_page * there;
}`;
/* the gear's frame (u_kind 0) and the shift lights beside it (1): five leaning ones on both sides, from outside in, as shiftfx.js's: from u_from on, full at u_to, then flashing. One shader for both
 * (the renderer has 16 made ready at once: scene.js FIRST). u_k: how big */
const MID_FS = HEAD + `uniform float u_page;
uniform float u_kick;
uniform float u_kind;
uniform float u_k;
uniform float u_shift;
uniform float u_flash;
uniform float u_rpm;
uniform float u_from;
uniform float u_to;
void frame() {
    vec2 q = abs((v_uv - 0.5) * u_rect.zw) / u_k; float d = max(max(q.x - 116.0, q.y - 56.0), dot(q, vec2(0.735, 0.678)) - 105.6), hot = u_shift * u_flash; vec3 c = vec3(0.0); float a = 0.0; vec3 k = mix(mix(vec3(1.0, 0.35, 0.77), vec3(0.25, 0.86, 1.0), sat(q.x / 116.0)), vec3(1.0, 0.16, 0.25), hot);
    ov(c, a, vec3(0.04, 0.012, 0.10), aa(d * u_k) * 0.88); add(c, a, k, 0.55 * exp(-abs(d) / 8.0) + 0.9 * u_kick * exp(-length(q) / 70.0)); ov(c, a, mix(k, vec3(1.0), 0.2), aa(abs(d) * u_k - 1.0 - u_k)); ov(c, a, vec3(1.0, 0.75, 0.94), aa(abs(d + 8.0) * u_k - 0.6) * 0.35);
    float m = u_live * u_page * smoothstep(0.62, 0.9, u_rev); gl_FragColor = vec4(min(c, vec3(1.0)), sat(a)) * m;
}
void lights() {
    vec2 q = (v_uv - 0.5) * u_rect.zw / u_k; float full = step(u_to, u_rpm), lvl = u_rpm < u_from ? 0.0 : 0.2 + 0.8 * sat((u_rpm - u_from) / max(u_to - u_from, 0.001)), x = abs(q.x + 0.41 * q.y), i = floor((260.5 - x) / 25.0), f = 248.0 - i * 25.0, d = max(abs(x - f) * 0.92 - 8.3, abs(q.y) - 17.0); if (i < 0.0 || i > 4.0) { gl_FragColor = vec4(0.0); return; }
    vec3 k = i < 0.5 ? vec3(0.21, 0.84, 1.0) : i < 1.5 ? vec3(0.36, 0.61, 1.0) : i < 2.5 ? vec3(0.75, 0.30, 1.0) : i < 3.5 ? vec3(1.0, 0.31, 0.72) : vec3(1.0, 0.48, 0.24); k = mix(k, vec3(1.0, 0.13, 0.22), full); float on = mix(step(i * 0.2 + 0.1, lvl), u_flash, full); vec3 c = vec3(0.0); float a = 0.0;
    ov(c, a, mix(vec3(0.16, 0.05, 0.26), k, on), aa(d * u_k) * mix(0.8, 1.0, on)); add(c, a, k, on * 0.40 * exp(-max(d, 0.0) / 5.0) * step(0.0, d)); float m = u_live * u_page * smoothstep(0.7, 0.95, u_rev); gl_FragColor = vec4(min(c, vec3(1.0)), sat(a)) * m;
}
void main() { if (u_kind < 0.5) frame(); else lights(); }`;
const PANEL_FS = HEAD + `uniform float u_page;
uniform float u_none;
uniform float u_nav;
void main() {
    ${P}    float x = abs(p.x - 960.0) - ${f1(PANEL.w / 2)}, y = p.y - ${f1(PANEL.y)}, d = max(max(max(-y, y - ${f1(PANEL.h)}), (x + ${f1(PANEL.lean)} * (y - ${f1(PANEL.cut)}) / ${f1(PANEL.h - PANEL.cut)}) * 0.992), (x - y + ${f1(PANEL.cut)}) * 0.707) , k = max(u_page, u_nav * 0.0); vec3 c = vec3(0.0); float a = 0.0;
    ov(c, a, vec3(0.047, 0.016, 0.11), aa(d) * 0.93 * mix(1.0, u_none, u_nav)); add(c, a, vec3(1.0, 0.25, 0.69), 0.5 * exp(-abs(d) / 5.0)); ov(c, a, vec3(1.0, 0.46, 0.79), aa(abs(d) - 1.6)); float m = u_live * k * smoothstep(0.6, 0.9, u_rev); gl_FragColor = vec4(min(c, vec3(1.0)), sat(a)) * m;
}`;

/* ---------- the foot ---------- */
const RAIL = { x: 0, y: 628, w: 1920, h: 25 };
/* u_kind 0 the fuel, 1 the middle with BCS's sign, 2 the coolant, 3 the line over them; u_fill under 0: not known */
const FOOT_FS = HEAD + 'float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * sat(dot(p, b) / dot(b, b))); }\n' + PT.PUMP + `uniform sampler2D u_tex;
uniform float u_kind;
uniform float u_fill;
uniform float u_mark;
void rail(vec2 p) {
    float u = abs(p.x - 960.0), y = u < 310.0 ? 650.0 : u < 360.0 ? 650.0 - (u - 310.0) * 0.22 : 639.0 + (u - 360.0) * 0.0185, d = p.y - y, e = smoothstep(960.0, 860.0, u); vec3 c = vec3(0.0); float a = 0.0;
    ov(c, a, vec3(0.035, 0.012, 0.08), aa(-d)); add(c, a, vec3(1.0, 0.24, 0.71), 0.5 * exp(-abs(d) / 3.0) * e); ov(c, a, vec3(1.0, 0.62, 0.88), aa(abs(d) - 1.1) * e); float m = u_live * smoothstep(0.45, 0.75, u_rev); gl_FragColor = vec4(min(c, vec3(1.0)), sat(a)) * m;
}
void main() {
    ${P}    if (u_kind > 2.5) { rail(p); return; } vec3 c = vec3(0.035, 0.012, 0.08) * mix(1.0, 0.45, sat((p.y - 656.0) / 60.0)); float a = 1.0; c *= sat((p.x - u_rect.x) / 12.0) * sat((u_rect.x + u_rect.z - p.x) / 12.0);
    if (u_kind > 0.5 && u_kind < 1.5) { vec2 z = (p - vec2(905.0, 666.0)) / vec2(110.0, 23.8); if (u_mark > 0.5 && z.x > 0.0 && z.x < 1.0 && z.y > 0.0 && z.y < 1.0) { vec4 t = texture2D(u_tex, (${v2([1, 701])} + z * ${v2([238, 50])}) / ${v2([TW, TH])}); c = c * (1.0 - t.a) + t.rgb; } }
    else {
        float s = step(1.0, u_kind), x = p.x - mix(156.0, 1530.0, s) + 0.44 * (p.y - 686.0), i = floor(x / 31.0), f = x - i * 31.0, d = max(max(-f, f - 28.0) * 0.91, max(668.0 - p.y, p.y - 686.0)); vec3 k = mix(vec3(0.21, 0.84, 1.0), i < 2.5 ? mix(vec3(0.16, 0.78, 1.0), vec3(0.75, 0.30, 1.0), i / 2.5) : mix(vec3(0.75, 0.30, 1.0), vec3(1.0, 0.16, 0.24), (i - 2.5) / 2.5), s);
        if (i >= 0.0 && i < 6.0) { float lit = u_fill >= 0.0 ? step((i + 0.5) / 6.0, u_fill + 0.001) : 0.0; if (i < 0.5) lit = max(lit, step(0.004, u_fill)); ov(c, a, mix(vec3(0.46, 0.32, 0.56), k, lit), aa(mix(abs(d + 0.8) - 0.8, d, lit))); }
        float g; if (s < 0.5) g = pump((p - vec2(126.0, 689.0)) / 0.86) * 0.86; else { vec2 o = p - vec2(1752.0, 676.0); float v = 2.0 * sin(o.x * 0.5); g = min(seg(o, vec2(0.0, -13.0), vec2(0.0, 3.0)) - 1.7, length(o - vec2(0.0, 4.5)) - 4.2); g = min(g, min(seg(o, vec2(2.0, -11.0), vec2(7.0, -11.0)), seg(o, vec2(2.0, -5.0), vec2(7.0, -5.0))) - 1.1); g = min(g, max(abs(o.y - 11.5 - v) - 1.2, abs(o.x) - 13.0)); }
        ov(c, a, vec3(1.0), aa(g));
    }
    float m = u_live * smoothstep(0.55, 0.85, u_rev); gl_FragColor = vec4(c, a) * m;
}`;

/* ---------- its own start and shutdown ---------- */
/* a film's bars and a fade over the scene, which flies in by itself (Drive.view()); then the gauges */
const START = { GAUGES: 2.2, END: 3.2, H: 720 };
START.FS = S.HEAD + MS.WINDOW + `uniform float u_start;
void main() {
    float t = u_start; if (t <= 0.0 || t >= ${f1(START.END)}) { gl_FragColor = vec4(0.0); return; }
    ${P}    float b = 1.0 - smoothstep(1.7, 2.5, t), a = max(1.0 - smoothstep(0.05, 0.75, t), step(0.001, b) * max(sat(84.0 * b - p.y + 0.5), sat(p.y - 720.0 + 84.0 * b + 0.5))); a = max(a, step(${f1(ART_H - 1)}, p.y) * b); a *= gearFree(p); out4(vec3(0.0), a);
}`;
START.build = (s, fx) => { fx('start', { x: 0, y: 0, w: 1920, h: START.H }, 9, START.FS, {}, ['start']); s.L.start.off = true; };
const AFTER = { gone: [2.1, 2.2], slow: 3 };
/* for stop.js, between its own HEAD and FOOT: night falls from the head, all closes into one pink line, which goes out */
const STOP_FS = `void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw; float q = ss(0.0, 0.95), y = p.y / 720.0, a = sat((q * 1.9 - y) * 1.25); if (q > 0.98) a = 1.0; vec3 c = mix(vec3(0.10, 0.03, 0.26), vec3(0.0), ss(0.35, 0.95)) * a;
    float h = abs(p.y - 330.0), w = 900.0 * ss(0.85, 1.05) * (1.0 - ss(1.15, 1.55)), e = sat((w - abs(p.x - 960.0)) / 40.0) * step(1.0, w); ov(c, a, vec3(1.0, 0.20, 0.67), 0.55 * exp(-h / 12.0) * e); ov(c, a, vec3(1.0, 0.42, 0.78), sat(4.0 - h) * e); ov(c, a, vec3(1.0), sat(1.8 - h) * e);
`;

/* ---------- what moves ---------- */
const FAST = 1000 / 60, SLOW = 1000 / 30, r4 = (v) => Math.round(v * 10000) / 10000, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); }, mix = (a, b, t) => a + (b - a) * t;
const DAY = 64, WAY = 0.55 / 3.6, LAP = 90, FULL = 9, FLOW = 68;        // (seconds of a day; the rows' way for a km/h; where rows and lane marks begin again; the traffic's own km/h)
const nightOf = (sky, t) => (sky === 'night' ? 1 : sky === 'sunset' ? 0 : smooth(-0.25, 0.45, -Math.cos(t * 2 * Math.PI / DAY)));
class Drive {
    constructor(s) {
        this.s = s; this.timer = null; this.at = 0; this.t = 0; this.way = 0; this.lane = 0; this.v = 0; this.lat = 0; this.night = nightOf(s.o.sky, 0); this.smoke = 0; this.brake = 0; this.kick = 0; this.gear = null; this.start = 0; this.sent = {}; this.why = '';
        this.cars = [{ z: 46, side: -1, id: 0 }, { z: 88, side: 1, id: 1 }];
        this.cam = [0, 0, 0, 1.035]; this.go = [0, 0, 3, this.night]; this.me = [0, 0, 0, 1]; this.fx = [0, 0, 0, 1]; this.tr = [0, 0, 0, 1];        // (made once, filled again: nothing is made while it runs)
    }
    kmh() { const d = this.s.d; if (!d || d.speed === null || d.speed === undefined) return 0; const v = typeof d.speedNow === 'number' ? d.speedNow : Number(d.speed) || 0; return Math.max(0, d.speedUnit === 'mph' ? v * 1.609344 : v); }
    allowed() { const s = this.s; return s.o.motion !== false && ['arming', 'start', 'intro', 'shown', 'closing'].indexOf(s.state) >= 0 && !s.black; }
    alert() { const s = this.s; return s.state === 'shown' ? PK.alert(s.d, s.panel) : ''; }
    poke() {
        const s = this.s; if (!this.allowed()) { this.stop(); return; }
        const why = this.alert(); if (why !== this.why) { this.why = why; if (why) s.log.info('scenery stands: ' + why); } if (why) { this.halt(); return; }
        if (!this.timer) { this.at = Date.now(); this.next(); }
    }
    next() { const quick = this.v > 0.5 || this.smoke > 0.01 || this.s.state !== 'shown'; this.timer = setTimeout(() => { this.timer = null; try { if (this.step(Date.now()) !== false) this.next(); } catch (e) { this.stop(); this.s.log.warn('drive: ' + (e && e.stack || e)); } }, Math.max(1, (quick ? FAST : SLOW) - (Date.now() - this.at))); }
    stop() { clearTimeout(this.timer); this.timer = null; }
    /* where it is: the road stands, no smoke, no lean */
    halt() { this.stop(); this.v = this.smoke = this.kick = 0; this.lat = 0; this.view(0); this.send(); }
    /* hidden: the next time from the scene as it is, without what it had left over */
    rest() { this.halt(); }
    step(now) {
        const s = this.s; if (!this.allowed()) { this.stop(); return false; } if (this.alert()) { this.halt(); return false; }
        const d = s.d || {}, dt = clamp((now - this.at) / 1000, 0, 0.1), kmh = this.kmh(), rpm = Number(d.rpm) || 0, start = s.state === 'start' && s.V.start.is ? Number(s.V.start.is[0]) : 0; this.at = now;
        this.t += dt; if (this.t > DAY * 60) this.t -= DAY * 60; this.v += (kmh - this.v) * (1 - Math.exp(-dt / 0.22)); if (kmh === 0 && this.v < 0.3) this.v = 0;
        this.way = (this.way + this.v * WAY * dt) % LAP; this.lane = (this.lane + this.v / 3.6 * dt) % (FULL * 1000);
        const g = d.gOk && this.v > 8 ? clamp(Number(d.gLat) || 0, -0.9, 0.9) : 0; this.lat += (g - this.lat) * Math.min(1, dt * 2.5);
        this.night += ((s.shutting ? 1 : nightOf(s.o.sky, this.t)) - this.night) * Math.min(1, dt * (s.shutting ? 4 : 1.6)); this.brake += ((d.brake === true ? 1 : 0) - this.brake) * Math.min(1, dt * 14);
        const m = /^[DSM]?(\d)$/.exec(String(d.gear || '')), n = m ? Number(m[1]) : null; if (n !== null && this.gear !== null && n > this.gear && this.v > 3) this.kick = 1; this.gear = n; this.kick = Math.max(0, this.kick - dt * 3.2);
        const red = s.o.redline || 7000, burn = (d.gear === 'P' && !(kmh > 0) && rpm > red * 0.6) || (start > 1.0 && start < 2.6); this.smoke += ((burn ? 1 : 0) - this.smoke) * Math.min(1, dt * (burn ? 5 : 1.5)); if (this.smoke < 0.01 && !burn) this.smoke = 0;
        this.cars.forEach((c) => { c.z += (FLOW - this.v) * WAY * dt * (this.v < 1 ? 0.55 : 1); if (c.z < 6.5) { c.z = 135; c.id = (c.id + 1) % 3; c.side = -c.side; } else if (c.z > 141) { c.z = this.v > FLOW ? 135 : 9; c.id = (c.id + 1) % 3; } });
        this.flame = Math.max(this.kick, rpm > red * 0.97 && d.gear === 'P' ? 1 : 0); this.view(start, rpm / red); this.send();
    }
    /* the camera and the car. start: seconds of the start animation */
    view(start, revs) {
        const t = this.t, k = clamp(this.v / 220, 0, 1), fly = start > 0 ? 1 - smooth(0.3, 2.3, start) : 0, in_ = start > 0 ? 1 - Math.pow(1 - clamp((start - 1) / 1.5, 0, 1), 3) : 1, sh = k * k * 1.5 + (revs > 0.6 && this.v < 1 ? 1.4 : 0), l = this.lat, burn = this.smoke * (start > 0 ? 0 : 1);
        this.cam[0] = Math.sin(t * 41) * sh - l * 16 - 190 * fly; this.cam[1] = Math.sin(t * 53) * sh + 70 * fly; this.cam[2] = l * 0.016 - 0.07 * fly; this.cam[3] = 1.035 + 0.05 * k + 0.035 * this.kick + 0.75 * fly;
        this.go[0] = this.way; this.go[1] = this.lane; this.go[2] = this.t; this.go[3] = this.night;
        this.me[0] = l * 26 + burn * 9 * Math.sin(t * 4.2) - 520 * (1 - in_); this.me[1] = (this.v > 5 ? Math.sin(t * 23) * Math.min(0.9, this.v / 150) : revs > 0.25 ? Math.sin(t * 60) * 0.6 * revs : 0) + 70 * (1 - in_); this.me[2] = l * 0.03 + burn * 0.022 * Math.sin(t * 4.2) + 0.16 * Math.sin(in_ * Math.PI); this.me[3] = mix(1.75, 1, in_);
        this.fx[0] = this.brake; this.fx[1] = this.flame || 0; this.fx[2] = this.smoke; this.fx[3] = in_;
        const c = this.cars, far = c[0].z > c[1].z ? 0 : 1; [far, 1 - far].forEach((q, i) => { this.tr[i] = c[q].z * c[q].side; this.tr[2 + i] = c[q].id; });
    }
    /* all in one message, only what changed */
    send() {
        const s = this.s, cr = s.cr; if (!cr || !s.V || !s.V.cam) return; const k = cr.sock, one = k && k.cork && k.uncork; if (one) k.cork();
        try { ['cam', 'go', 'me', 'fx', 'tr'].forEach((n) => { const v = this[n].map(r4), j = v.join(); if (this.sent[n] !== j) { this.sent[n] = j; cr.setValue(s.V[n].ref, v); } }); { const v = r4(this.kick); if (this.sent.kick !== v) { this.sent.kick = v; cr.setValue(s.V.kick.ref, v); } } } finally { if (one) k.uncork(); }
    }
}

/* ---------- made by scene.js _build() ---------- */
function piece(n) {
    const q = A.at[n], b = Buffer.alloc(q[1]), f = fs.openSync(path.join(__dirname, 'art_neon.pack'), 'r');
    try { if (fs.readSync(f, b, 0, q[1], q[0]) !== q[1]) throw new Error('art_neon.pack is cut off'); } finally { fs.closeSync(f); }
    return b;
}
const VALUES = ['kick'], WHITE = [1, 1, 1], DIM = [0.90, 0.77, 0.95], RED = [1, 0.36, 0.41], INK = { sky: [1, 0.31, 0.72], text: WHITE, foot: WHITE, unit: DIM, temp: WHITE, at: 1655, own: true, card: true, tyres: { y: 226, k: 1.02 } };
const PAGED = 'trip nav media g power temps tyres', TEXT_Y = 678, SLANT = 0.18;
const cap = (v, f) => Math.round(v * FONT[f].line / FONT[f].cap * 100) / 100;
function build(s, S_, fx, text) {
    const cr = s.cr, red = Math.round(s.o.redline / s.max * 1000) / 1000, n = s.max / 1000, sign = !s.o.bench && s.o.sign ? 1 : 0, nav = s.page === 'nav' ? 1 : 0;
    cr.set(fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, MS.GROUND, { u_bottom: (s.o.bottom || 652) + 9, u_sign: sign, u_line: [0, 0, 0] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    ['cam', 'go', 'me', 'fx', 'tr'].forEach((k) => { s.V[k] = { ref: cr.value({ target: 'panel', type: 'vec4', v: k === 'cam' ? [0, 0, 0, 1.035] : k === 'me' ? [0, 0, 0, 1] : [0, 0, 0, 0] }), anim: 0 }; });
    const tex = (k, format) => { const q = A.at[k], a = cr.asset({ target: 'panel', format: format, w: q[2], h: q[3], sampling: 'bilinear' }); cr.pixels(a, null, piece(k)); return a; };
    const things = tex('things', 'etc2rgba');
    { const ref = fx('scene', { x: 0, y: 0, w: 1920, h: ART_H }, 1, SCENE_FS, { u_nav: nav, u_sign: sign }, ['none', 'start', 'cam', 'go']); cr.bind(ref, 'u_sky', tex('sky', 'etc2rgb')); cr.bind(ref, 'u_city', tex('city', 'etc2rgba')); cr.bind(ref, 'u_land', tex('ground', 'etc2rgb')); }
    { const ref = cr.mesh({ target: 'panel', klass: 'overlay', z: 42, x: 0, y: 0, w: 1920, h: ART_H, visible: 0, projection: 'ortho', ortho_h: ART_H, near: 0.1, far: 10, cz: 5 });
        cr.part(ref, 1, { vs: THINGS_VS, fs: THINGS_FS, depth: 0, cull: 'none', blend: 'premultiplied' }); [['u_nav', nav], ['u_sign', sign]].forEach((q) => cr.uniform(ref, q[0], [q[1]], { part: 1 })); cr.geometry(ref, 1, geometry()); cr.bind(ref, 'u_tex', things, 1);
        ['live', 'rev', 'none', 'start', 'cam', 'go', 'me', 'fx', 'tr'].forEach((k) => cr.link(ref, 'u_' + k, s.V[k].ref, 1)); s.L.things = { ref: ref, page: '' }; }
    // the dials: the speed's figures and the revs' in a layer each
    const dial = (c) => ({ x: c[0] - 300, y: c[1] - 300, w: 600, h: 600 });
    { const ref = fx('dash', dial(L), 4, DIAL_FS, { u_kind: 0, u_n: 11, u_small: 3, u_red: 2, u_shift: 0 }, ['flash']); cr.link(ref, 'u_rpm', s.V.spd.ref); cr.bind(ref, 'u_tex', things); }
    cr.bind(fx('tach', dial(R), 4, DIAL_FS, { u_kind: 1, u_n: n, u_small: 2, u_red: red, u_shift: 0 }, ['rpm', 'flash']), 'u_tex', things);
    const face = (name, c, parts, size, lots, color) => s.group(name, 'mrnum', [c[0] - 220, c[1] - 220, 440, 440], (color || WHITE).concat(1), parts, { n: lots, z: 6, at: 0.5, size: cap(size, 'mrnum'), slant: SLANT, own: true });
    { const p = {}; for (let i = 0; i <= 11; i++) p['s' + i] = [220, 220, 'center']; face('figL', L, p, 21, 40); s.speedUnit = ''; }
    { const p = {}; for (let i = 0; i <= n; i++) { const q = at('R', i / n, n > 8 ? 197 : 194); p['n' + i] = [220 + q[0], 220 + q[1], 'center']; } { const low = {}, high = {}; Object.keys(p).forEach((k, i) => { (i * 1000 < s.o.redline ? low : high)[k] = p[k]; }); face('figR', R, low, n > 8 ? 25 : 28, 12); if (Object.keys(high).length) face('figH', R, high, n > 8 ? 25 : 28, 12, RED); } for (let i = 0; i <= n; i++) s._say('n' + i, i); }
    /* cap_: how high its figures are; y: their middle */
    const put = (name, font, x, y, cap_, align, w, color, o) => { const z = cap(cap_, font), h = Math.ceil(z / 2) * 2 + 2; text(name, font, [align === 'left' ? x - 12 : align === 'right' ? x - w + 12 : Math.round(x - w / 2), Math.round(y - h / 2), w, h], color.concat(1), align, Object.assign({ n: 12, z: 7, at: 0.6, size: z, fine: align === 'left' ? 12 : align === 'right' ? -12 : 0, down: (h - z) / 2 }, o)); }, lean = { slant: SLANT, own: true };
    put('speed', 'mrnum', L[0] + 3, L[1] + 6, 68, 'center', 262, WHITE, lean); put('unit', 'nctext', L[0] - 2, L[1] + 68, 18, 'center', 150, WHITE, Object.assign({ text: 'km/h' }, lean));
    put('state', 'mrnum', R[0] + 3, R[1] + 6, 62, 'center', 262, WHITE, lean); put('x1000', 'nctext', R[0] - 2, R[1] + 68, 16.5, 'center', 190, WHITE, Object.assign({ text: '1/min x1000' }, lean));
    // the middle: large while no page is up, small under a page
    cr.bind(fx('sign', SIGN_AT, 4, SIGN_FS, {}, ['start', 'page'], 'empty'), 'u_tex', tex('sign', 'etc2rgba'));
    { const ref = fx('panel', { x: PANEL.x - 16, y: PANEL.y - 16, w: PANEL.w + 32, h: PANEL.h + 32 }, 2, PANEL_FS, { u_nav: nav }, ['none', 'page'], PAGED); s.L.panel.ref = ref; }
    const near = { u_from: Math.round(s.o.shift * 745 / s.max) / 1000, u_to: Math.round(s.o.shift * 1000 / s.max) / 1000 };
    [['', HEX, 1, 'empty'], ['2', HEX2, SMALL, PAGED]].forEach((q) => {
        const c = q[1], k = q[2], box = (w, h) => ({ x: Math.round(c[0] - w * k / 2), y: Math.round(c[1] - h * k / 2), w: Math.round(w * k), h: Math.round(h * k) }), page = q[3];
        fx('hex' + q[0], box(300, 170), 4, MID_FS, Object.assign({ u_kind: 0, u_k: k, u_shift: 0 }, near), ['page', 'kick', 'flash', 'rpm'], page); fx('shift' + q[0], box(544, 60), 4, MID_FS, Object.assign({ u_kind: 1, u_k: k, u_shift: 0 }, near), ['page', 'kick', 'flash', 'rpm'], page);
        // (a gear up: the figure jumps, a blue and a pink one beside it for a moment)
        const g = (name, dx, color, o) => put(name, 'mrnum', c[0] + dx * k, c[1] + 3 * k, 62 * k, 'center', Math.round(220 * k), color, Object.assign({ n: 12, z: 6, page: page }, lean, o));
        if (!q[0]) { [['C', -16, [0.0, 0.86, 1.0]], ['P', 16, [1.0, 0.16, 0.59]]].forEach((w) => { g('gear' + w[0], w[1], w[2], { z: 5 }); cr.link(s.L['gear' + w[0]].ref, 'u_page', s.V.kick.ref); }); }
        g('gear' + q[0], 0, WHITE, q[0] ? {} : { figure: [1, 0.999], grow: 0.36 }); if (!q[0]) cr.link(s.L.gear.ref, 'u_rpm', s.V.kick.ref);
    });
    // the foot, in the places BMW leaves
    cr.bind(fx('rail', RAIL, 5, FOOT_FS, { u_kind: 3, u_fill: 0, u_mark: 0 }), 'u_tex', things); const strip = (a) => ({ x: a[0], y: 654, w: a[1] - a[0], h: 66 });
    [['footL', LINE.left, 0], ['footM', [LINE.mid[0], GEAR.x0], 1], ['footR', LINE.right, 2]].forEach((q) => cr.bind(fx(q[0], strip(q[1]), 5, FOOT_FS, { u_kind: q[2], u_fill: -1, u_mark: 1 }), 'u_tex', things));
    put('b_range', 'nctext', 362, TEXT_Y, 18, 'left', 140, WHITE, { n: 12 }); put('b_mode', 'nctext', 885, TEXT_Y, 17.5, 'right', 182, WHITE, { n: 12 }); put('b_temp', 'nctext', 1130, TEXT_Y, 17.5, 'center', 190, WHITE, { n: 12 }); put('b_clock', 'nctext', 1296, TEXT_Y, 17.5, 'center', 150, WHITE, { n: 12 });
    s.group('b_marks', 'nctext', [1512, 692, 258, 22], DIM.concat(1), { cm0: [24, 11, 'center'], cm1: [116, 11, 'center'], cm2: [200, 11, 'center'] }, { n: 12, z: 7, at: 0.6, size: cap(10, 'nctext') });
    CARS.build(s, fx, { cx: 960, cy: 681, k: 0.70 }); s.L.car.off = true;
    MR.pages(s, S_, fx, text, MR.writing(s, text), INK);
    s.ride = new Drive(s); s.ride.view(0); s.ride.send();
}
function scale(s, unit) {
    const q = topOf(unit), n = q[0] / q[1]; s.speedUnit = unit; s._uni('dash', 'u_small', q[1] / 10);
    for (let i = 0; i <= n; i++) { const z = at('L', i / n, i > 3 && i < 10 ? 191 : 195); s.G['s' + i].parts['s' + i] = [220 + z[0], 220 + z[1], 'center']; s.said['s' + i] = String(i * q[1]); }
    s._sayAll(s.G.s0);
}
const no = (v) => v === null || v === undefined || v === '';
/* the values, from scene.js _draw() */
function draw(s, d) {
    if (d.speedUnit !== s.speedUnit) { scale(s, d.speedUnit); if (s.V.spd && s.state === 'shown') s.speed(d.speed, d.speedNow); }
    s._say('speed', no(d.speed) ? '--' : d.speed); s._say('unit', d.speedUnit); const g = String(d.gear || '-'), m = /^[DSM](\d)$/.exec(g), big = m ? m[1] : g; s._say('state', g); ['gear', 'gearC', 'gearP', 'gear2'].forEach((k) => s._say(k, big));
    if (no(d.rpm) && s.state === 'shown' && s.rpmTo !== 0) s.rpm(null);
    const on = s.o.line !== false, l = on && !no(d.range), r = on && !no(d.coolant), open = CARS.draw(s, d), car = !!open || !!(d.belts && d.belts.indexOf(2) >= 0);
    ['ground', 'end'].forEach((k) => s._uni(k, 'u_line', [l ? 1 : 0, 1, r ? 1 : 0])); ['footL', 'b_range'].forEach((k) => s._want(k, l)); ['footR', 'b_marks'].forEach((k) => s._want(k, r));
    s._say('b_range', no(d.range) ? '--' : d.range + ' ' + (d.farUnit || 'km')); s._uni('footL', 'u_fill', PT.part(d.fuel, 0, 1)); s._uni('footR', 'u_fill', PT.part(d.coolantC, 40, 130));
    { const f = d.tempUnit === '\u00b0F'; (f ? ['120', '210', '300 \u00b0F'] : ['50', '100', '150 \u00b0C']).forEach((t, i) => s._say('cm' + i, t)); }
    s._say('b_mode', open || PK.modeText(d).replace('--', '')); s._say('b_temp', no(d.outside) ? '' : d.outside + ' ' + (d.outsideUnit === undefined ? d.tempUnit : d.outsideUnit)); s._say('b_clock', d.clock ? d.clock + (d.half ? ' ' + d.half : '') : ''); s._want('car', car); s._uni('footM', 'u_mark', car ? 0 : 1);
    { const v = s.page === 'nav' ? 1 : 0; if (s.said['things.u_nav'] !== v) { s.said['things.u_nav'] = v; s.cr.uniform(s.L.things.ref, 'u_nav', [v], { part: 1 }); s.cr.uniform(s.L.scene.ref, 'u_nav', [v]); s.cr.uniform(s.L.panel.ref, 'u_nav', [v]); } }
    s.ride.poke(); MR.drawPages(s, d);
}
/* the scene's own hook for the shift point: the gear's frame flashes with the lights */
function shift(s, on) { ['hex', 'hex2'].forEach((k) => s._uni(k, 'u_shift', on ? 1 : 0)); }
/* the brake lights, in the moment the speed says so (main.js onSpeed); Drive reads d.brake, which is set with it */
function brake(s, on) { if (s.d) s.d.brake = on === true; }
/* without one of these it is no instrument: BMW's own cluster then (scene.js broken()). The scene is not among them */
const NEED = ['dash', 'tach', 'figL', 'figR', 'speed', 'state'];
module.exports = { ROWS: true, START, NEED, STOP_FS, AFTER, FADES: true, ALBUM_AT: MR.CARD_AT, VALUES, build, draw, shift, brake, place, left, speedPart, topOf, at, scaleOf, fonts, FIT, SOFT, FONTS, SIGN, LINE, GEAR, LAMPS, L, R, RADIUS, PANEL, Drive, nightOf, geometry, KIND, SCENE_FS, THINGS_VS, THINGS_FS, DIAL_FS, A };
