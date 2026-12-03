// math3.js — small mat4/vec3 library for the custom raw-WebGL engine.
// All original code, written for Neon Velocity. Column-major mat4, like WebGL.

// ------------------------------------------------------------ scalars
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------ vec3
export function v3(x = 0, y = 0, z = 0) { return [x, y, z]; }
export function v3Add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
export function v3Sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
export function v3Scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
export function v3Dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function v3Cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function v3Len(a) { return Math.hypot(a[0], a[1], a[2]); }
export function v3Norm(a) {
  const l = v3Len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function v3Lerp(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

// ------------------------------------------------------------ mat4 (column-major, Float32Array(16))
export function m4Identity() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}
export function m4Multiply(a, b) {
  // returns a * b
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}
export function m4Perspective(fovyRad, aspect, near, far) {
  const f = 1 / Math.tan(fovyRad / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}
export function m4LookAt(eye, center, up) {
  const z = v3Norm(v3Sub(eye, center));
  const x = v3Norm(v3Cross(up, z));
  const y = v3Cross(z, x);
  const m = new Float32Array(16);
  m[0] = x[0]; m[1] = y[0]; m[2] = z[0]; m[3] = 0;
  m[4] = x[1]; m[5] = y[1]; m[6] = z[1]; m[7] = 0;
  m[8] = x[2]; m[9] = y[2]; m[10] = z[2]; m[11] = 0;
  m[12] = -v3Dot(x, eye); m[13] = -v3Dot(y, eye); m[14] = -v3Dot(z, eye); m[15] = 1;
  return m;
}
export function m4Translate(x, y, z) {
  const m = m4Identity();
  m[12] = x; m[13] = y; m[14] = z;
  return m;
}
export function m4Scale(x, y, z) {
  const m = m4Identity();
  m[0] = x; m[5] = y; m[10] = z;
  return m;
}
export function m4RotateX(a) {
  const c = Math.cos(a), s = Math.sin(a);
  const m = m4Identity();
  m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
  return m;
}
export function m4RotateY(a) {
  const c = Math.cos(a), s = Math.sin(a);
  const m = m4Identity();
  m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
  return m;
}
export function m4RotateZ(a) {
  const c = Math.cos(a), s = Math.sin(a);
  const m = m4Identity();
  m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
  return m;
}
// Compose model matrix: translate * rotY * rotX * rotZ * scale
export function m4Model(px, py, pz, ry, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let m = m4Translate(px, py, pz);
  m = m4Multiply(m, m4RotateY(ry));
  if (rx) m = m4Multiply(m, m4RotateX(rx));
  if (rz) m = m4Multiply(m, m4RotateZ(rz));
  if (sx !== 1 || sy !== 1 || sz !== 1) m = m4Multiply(m, m4Scale(sx, sy, sz));
  return m;
}
export function m4TransformPoint(m, p) {
  const x = p[0], y = p[1], z = p[2];
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}
