// gl.js — raw WebGL1 rendering core for Neon Velocity.
// One lit shader program (vertex color + emissive + fog), one point-sprite
// program for particles, and a tiny mesh builder that emits interleaved
// position/normal/color/emissive arrays. No libraries, no textures: every
// surface is a flat-shaded low-poly face with a vertex color.

import { m4Identity } from './math3.js';

const VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute float aEmissive;
uniform mat4 uMVP;
uniform mat4 uModel;
uniform vec3 uLightDir;
varying vec3 vColor;
varying float vEmissive;
varying float vFog;
varying float vLambert;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  gl_Position = uMVP * wp;
  vec3 n = normalize(mat3(uModel) * aNormal);
  vLambert = 0.35 + 0.65 * max(0.0, dot(n, normalize(uLightDir)));
  vColor = aColor;
  vEmissive = aEmissive;
  // fog by distance from camera (camera sits at origin in view space, so
  // use view-space depth via gl_Position.w as a cheap proxy)
  vFog = gl_Position.w;
}
`;

const FS = `
precision mediump float;
varying vec3 vColor;
varying float vEmissive;
varying float vFog;
varying float vLambert;
uniform vec3 uFogColor;
uniform vec2 uFogRange; // near, far
uniform float uFogOn;
void main() {
  vec3 col = vColor * mix(vLambert, 1.0, vEmissive);
  col += vColor * vEmissive * 0.9; // neon glow lift
  if (uFogOn > 0.5) {
    float f = clamp((vFog - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
    col = mix(col, uFogColor, f * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const PVS = `
attribute vec3 aPos;
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
uniform mat4 uMVP;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 p = uMVP * vec4(aPos, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(aSize * 300.0 / max(1.0, p.w), 1.0, 64.0);
  vColor = aColor;
  vAlpha = aAlpha;
}
`;

const PFS = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  float a = smoothstep(0.5, 0.05, r) * vAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('shader compile: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('program link: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

// ---------------------------------------------------------------- GL core
export class GL {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' })
      || canvas.getContext('experimental-webgl');
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this.prog = linkProgram(gl, VS, FS);
    this.pprog = linkProgram(gl, PVS, PFS);
    this.loc = {};
    for (const n of ['aPos', 'aNormal', 'aColor', 'aEmissive']) {
      this.loc[n] = gl.getAttribLocation(this.prog, n);
    }
    for (const n of ['uMVP', 'uModel', 'uLightDir', 'uFogColor', 'uFogRange', 'uFogOn']) {
      this.loc[n] = gl.getUniformLocation(this.prog, n);
    }
    this.ploc = {};
    for (const n of ['aPos', 'aSize', 'aColor', 'aAlpha']) {
      this.ploc[n] = gl.getAttribLocation(this.pprog, n);
    }
    this.ploc.uMVP = gl.getUniformLocation(this.pprog, 'uMVP');
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearDepth(1);
    this.vp = null; // view-projection matrix for this frame
    this.fogColor = [0.1, 0.05, 0.2];
    this.fogRange = [220, 900];
    this.fogOn = 1;
    this.lightDir = [0.4, 0.8, 0.3];
  }

  resize(w, h) {
    this.gl.viewport(0, 0, w, h);
  }

  beginFrame(vp, clearColor) {
    const gl = this.gl;
    this.vp = vp;
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  drawMesh(mesh, model) {
    const gl = this.gl;
    gl.useProgram(this.prog);
    // The shader applies uModel itself (world position + normals), so uMVP
    // must be the view-projection matrix ONLY — passing vp*model here would
    // apply the model transform twice and throw every mesh off-position.
    gl.uniformMatrix4fv(this.loc.uMVP, false, this.vp);
    gl.uniformMatrix4fv(this.loc.uModel, false, model);
    gl.uniform3fv(this.loc.uLightDir, this.lightDir);
    gl.uniform3fv(this.loc.uFogColor, this.fogColor);
    gl.uniform2fv(this.loc.uFogRange, this.fogRange);
    gl.uniform1f(this.loc.uFogOn, this.fogOn);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    const stride = 10 * 4;
    gl.enableVertexAttribArray(this.loc.aPos);
    gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.loc.aNormal);
    gl.vertexAttribPointer(this.loc.aNormal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(this.loc.aColor);
    gl.vertexAttribPointer(this.loc.aColor, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(this.loc.aEmissive);
    gl.vertexAttribPointer(this.loc.aEmissive, 1, gl.FLOAT, false, stride, 36);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  drawPoints(points) {
    // points: Float32Array [x,y,z,size,r,g,b,alpha] * n
    if (!points || points.length === 0) return;
    const gl = this.gl;
    const n = points.length / 8;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.DYNAMIC_DRAW);
    gl.useProgram(this.pprog);
    gl.uniformMatrix4fv(this.ploc.uMVP, false, this.vp);
    const stride = 8 * 4;
    gl.enableVertexAttribArray(this.ploc.aPos);
    gl.vertexAttribPointer(this.ploc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.ploc.aSize);
    gl.vertexAttribPointer(this.ploc.aSize, 1, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(this.ploc.aColor);
    gl.vertexAttribPointer(this.ploc.aColor, 3, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(this.ploc.aAlpha);
    gl.vertexAttribPointer(this.ploc.aAlpha, 1, gl.FLOAT, false, stride, 28);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.depthMask(true);
    gl.deleteBuffer(buf);
  }
}

// ---------------------------------------------------------------- mesh builder
// Vertices are interleaved: pos(3) normal(3) color(3) emissive(1).
export class MeshBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.col = []; this.emi = []; this.idx = [];
  }
  get vcount() { return this.pos.length / 3; }

  // Push one triangle with a flat normal and one color/emissive.
  tri(a, b, c, color, emissive = 0) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const base = this.vcount;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(color[0], color[1], color[2]);
      this.emi.push(emissive);
    }
    this.idx.push(base, base + 1, base + 2);
  }
  quad(a, b, c, d, color, emissive = 0) {
    this.tri(a, b, c, color, emissive);
    this.tri(a, c, d, color, emissive);
  }
  // Axis-aligned box centered at (cx,cy,cz) with size (sx,sy,sz), per-face color.
  // faces: {top,bottom,front,back,left,right} hex or [r,g,b]; default single color.
  box(cx, cy, cz, sx, sy, sz, color, emissive = 0, faceColors = null) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    const c = (name) => (faceColors && faceColors[name]) || color;
    // top (+y), bottom (-y), front (+z), back (-z), right (+x), left (-x)
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], c('top'), emissive);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c('bottom'), emissive);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c('front'), emissive);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c('back'), emissive);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c('right'), emissive);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c('left'), emissive);
  }
  // Vertical prism (cylinder) with n sides, centered at (cx,cy,cz).
  prism(cx, cy, cz, radius, height, sides, color, emissive = 0) {
    const y0 = cy - height / 2, y1 = cy + height / 2;
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const [ax, az] = pts[i], [bx, bz] = pts[j];
      this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], color, emissive);
    }
    // top fan
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri([cx, y1, cz], [pts[j][0], y1, pts[j][1]], [pts[i][0], y1, pts[i][1]], color, emissive);
    }
  }
  // Horizontal cylinder (axis along X) — a wheel.
  wheel(cx, cy, cz, radius, width, color, emissive = 0) {
    const sides = 10;
    const x0 = cx - width / 2, x1 = cx + width / 2;
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cy + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const [ay, az] = pts[i], [by, bz] = pts[j];
      this.quad([x0, ay, az], [x1, ay, az], [x1, by, bz], [x0, by, bz], color, emissive);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri([x1, cy, cz], [x1, pts[i][0], pts[i][1]], [x1, pts[j][0], pts[j][1]], color, emissive);
      this.tri([x0, cy, cz], [x0, pts[j][0], pts[j][1]], [x0, pts[i][0], pts[i][1]], color, emissive);
    }
  }
  // Cone (pyramid) pointing up, base at cy.
  cone(cx, cy, cz, radius, height, sides, color, emissive = 0) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri(pts[i].length ? [pts[i][0], cy, pts[i][1]] : [0, 0, 0],
        [pts[j][0], cy, pts[j][1]], [cx, cy + height, cz], color, emissive);
    }
  }
  // Flat disc facing up at height y (for sun / ground glows), n-gon.
  disc(cx, cy, cz, radius, sides, color, emissive = 0) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri([cx, cy, cz], pts[i], pts[j], color, emissive);
    }
  }
  // Flat disc facing +z (XY plane) — for the sun billboard.
  discZ(cx, cy, cz, radius, sides, color, emissive = 0) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, cz]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri([cx, cy, cz], pts[j], pts[i], color, emissive);
    }
  }

  build(gl) {
    const n = this.vcount;
    const data = new Float32Array(n * 10);
    for (let i = 0; i < n; i++) {
      data[i * 10] = this.pos[i * 3];
      data[i * 10 + 1] = this.pos[i * 3 + 1];
      data[i * 10 + 2] = this.pos[i * 3 + 2];
      data[i * 10 + 3] = this.nor[i * 3];
      data[i * 10 + 4] = this.nor[i * 3 + 1];
      data[i * 10 + 5] = this.nor[i * 3 + 2];
      data[i * 10 + 6] = this.col[i * 3];
      data[i * 10 + 7] = this.col[i * 3 + 1];
      data[i * 10 + 8] = this.col[i * 3 + 2];
      data[i * 10 + 9] = this.emi[i];
    }
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(this.idx), gl.STATIC_DRAW);
    return { vbo, ibo, count: this.idx.length };
  }
}
