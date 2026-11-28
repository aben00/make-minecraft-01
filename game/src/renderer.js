// The eyes of the isles: a small WebGL2 renderer with three shaders (sky, voxels, glow),
// chunk meshes with baked occlusion, a warm day/night palette, fog, waterfalls, the teal
// sky-rifts, drifting crystal motes, block particles and the Sky Beacon's beam.

import { CHUNK } from './config.js';
import { clamp } from './random.js';
import { buildAtlas, buildFxSheet } from './textures.js';
import { chunkKey, listChunks, meshChunk } from './mesher.js';

const SKY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform vec3 uForward, uRight, uUp;
uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uHaze, uCamPos;
uniform float uTanHalf, uAspect, uTime, uNight, uDay;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += vnoise(p) * a;
    p = p * 2.03 + vec2(11.3, 7.7);
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 dir = normalize(uForward + uRight * (vUV.x * uTanHalf * uAspect) + uUp * (vUV.y * uTanHalf));
  float h = dir.y;
  vec3 col = mix(uHorizon, uZenith, smoothstep(-0.04, 0.55, h));

  float sd = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * pow(sd, 6.0) * 0.30;
  col += uSunColor * pow(sd, 42.0) * 0.55;
  col += uSunColor * smoothstep(0.99935, 0.99978, sd) * 2.6 * uDay;

  float moonDot = max(dot(dir, -uSunDir), 0.0);
  col += vec3(0.72, 0.82, 1.0) * smoothstep(0.99955, 0.99985, moonDot) * uNight * 1.5;

  if (uNight > 0.02 && h > 0.01) {
    vec3 sp = floor(dir * 430.0);
    float s = hash21(sp.xy + sp.z * 17.0);
    float twinkle = 0.55 + 0.45 * sin(uTime * 1.9 + s * 50.0);
    col += vec3(0.85, 0.92, 1.0) * step(0.9972, s) * uNight * twinkle * 1.1;
  }

  if (dir.y > 0.012) {
    for (int i = 0; i < 2; i++) {
      float deck = 168.0 + float(i) * 46.0;
      float t = (deck - uCamPos.y) / dir.y;
      if (t > 0.0 && t < 2600.0) {
        vec2 p = uCamPos.xz + dir.xz * t;
        float n = fbm(p * (0.0042 + float(i) * 0.0016) + vec2(uTime * 0.0045, uTime * 0.0012));
        float cov = smoothstep(0.52, 0.69, n) * (1.0 - float(i) * 0.35);
        vec3 cloudCol = mix(uHorizon * 1.05 + uZenith * 0.1, uSunColor * 0.95 + vec3(0.16, 0.13, 0.1), smoothstep(0.5, 0.8, n));
        cloudCol = mix(cloudCol, uHaze, smoothstep(0.62, 0.98, h) * 0.55);
        float fade = smoothstep(0.012, 0.09, dir.y);
        col = mix(col, cloudCol, cov * fade * 0.62);
      }
    }
  }

  col = mix(uHaze, col, smoothstep(-0.32, 0.01, h));
  col += (hash21(vUV * 1000.0) - 0.5) * 0.006;
  outColor = vec4(col, 1.0);
}`;

const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in float aLight;
layout(location = 3) in float aGlow;
layout(location = 4) in vec3 aNormal;
uniform mat4 uVP;
uniform vec3 uEye;
uniform float uFogNear, uFogFar;
out vec2 vUV;
out float vLight;
out float vGlow;
out vec3 vNormal;
out float vFog;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  vUV = aUV;
  vLight = aLight;
  vGlow = aGlow;
  vNormal = aNormal;
  vFog = smoothstep(uFogNear, uFogFar, distance(aPos, uEye));
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in float vLight;
in float vGlow;
in vec3 vNormal;
in float vFog;
uniform sampler2D uAtlas;
uniform vec3 uSunDir, uSunColor, uAmbient, uFogColor, uSunTint;
uniform float uGlow;
out vec4 outColor;
void main() {
  vec3 base = texture(uAtlas, vUV).rgb;
  vec3 n = normalize(vNormal);
  float ndl = max(dot(n, uSunDir), 0.0);
  float back = max(dot(n, -uSunDir), 0.0) * 0.22;
  vec3 light = uAmbient + uSunColor * ndl * 0.9 + uSunTint * back;
  vec3 col = base * vLight * light;
  float glow = vGlow * uGlow;
  col += base * glow * (0.35 + 0.65 * dot(base, vec3(0.33)));
  col += vec3(0.04, 0.022, 0.095) * (1.0 - vLight) * 0.8;
  col = mix(col, uFogColor, vFog);
  col = col / (col + vec3(0.82)) * 1.55;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const FX_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in vec4 aColor;
uniform mat4 uVP;
uniform vec3 uEye;
uniform float uFogNear, uFogFar;
out vec2 vUV;
out vec4 vColor;
out float vFog;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  vUV = aUV;
  vColor = aColor;
  vFog = smoothstep(uFogNear, uFogFar, distance(aPos, uEye));
}`;

const FX_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in vec4 vColor;
in float vFog;
uniform sampler2D uFx;
uniform vec3 uFogColor;
uniform vec4 uTile;
uniform float uScroll, uTime;
out vec4 outColor;
void main() {
  vec2 local = fract(vec2(vUV.x, vUV.y + uScroll * uTime));
  vec4 tex = texture(uFx, uTile.xy + local * uTile.zw);
  vec3 col = tex.rgb * vColor.rgb;
  float a = tex.a * vColor.a;
  col = mix(col, uFogColor, vFog * 0.8);
  outColor = vec4(col, a * (1.0 - vFog * 0.85));
}`;

const PALETTE = [
  { e: -0.7, zenith: '#070c1e', horizon: '#111a38', haze: '#0b1226', fog: '#0d1428', sun: '#7e93c9', amb: 0.36, sunI: 0.18, night: 1 },
  { e: -0.06, zenith: '#231f4d', horizon: '#7c4060', haze: '#332545', fog: '#4a3450', sun: '#ff9b6e', amb: 0.45, sunI: 0.36, night: 0.5 },
  { e: 0.08, zenith: '#39568f', horizon: '#ff9d5e', haze: '#7f5364', fog: '#b8785c', sun: '#ffc07a', amb: 0.56, sunI: 0.7, night: 0.08 },
  { e: 0.34, zenith: '#43699e', horizon: '#f8c08a', haze: '#a97e72', fog: '#d6a987', sun: '#ffe2b6', amb: 0.68, sunI: 0.9, night: 0 },
  { e: 0.9, zenith: '#4a78ad', horizon: '#ffd9a3', haze: '#b2917c', fog: '#e3bd95', sun: '#fff1d2', amb: 0.76, sunI: 1.0, night: 0 },
];

function hexVec(hex) {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

function mixVec(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function paletteAt(elevation) {
  let a = PALETTE[0];
  let b = PALETTE[0];
  if (elevation >= PALETTE[PALETTE.length - 1].e) {
    a = PALETTE[PALETTE.length - 1];
    b = a;
  } else {
    for (let i = 0; i < PALETTE.length - 1; i += 1) {
      if (elevation >= PALETTE[i].e && elevation <= PALETTE[i + 1].e) {
        a = PALETTE[i];
        b = PALETTE[i + 1];
        break;
      }
    }
  }
  const span = b.e - a.e || 1;
  const t = clamp((elevation - a.e) / span, 0, 1);
  return {
    zenith: mixVec(hexVec(a.zenith), hexVec(b.zenith), t),
    horizon: mixVec(hexVec(a.horizon), hexVec(b.horizon), t),
    haze: mixVec(hexVec(a.haze), hexVec(b.haze), t),
    fog: mixVec(hexVec(a.fog), hexVec(b.fog), t),
    sun: mixVec(hexVec(a.sun), hexVec(b.sun), t),
    amb: a.amb + (b.amb - a.amb) * t,
    sunI: a.sunI + (b.sunI - a.sunI) * t,
    night: a.night + (b.night - a.night) * t,
  };
}

function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

function lookAt(eye, fwd, right, up) {
  const m = new Float32Array(16);
  m[0] = right.x;
  m[4] = right.y;
  m[8] = right.z;
  m[12] = -(right.x * eye.x + right.y * eye.y + right.z * eye.z);
  m[1] = up.x;
  m[5] = up.y;
  m[9] = up.z;
  m[13] = -(up.x * eye.x + up.y * eye.y + up.z * eye.z);
  m[2] = -fwd.x;
  m[6] = -fwd.y;
  m[10] = -fwd.z;
  m[14] = fwd.x * eye.x + fwd.y * eye.y + fwd.z * eye.z;
  m[15] = 1;
  return m;
}

function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(p)}`);
  return p;
}

class Batch {
  constructor(tile, additive, scroll) {
    this.tile = tile;
    this.additive = additive;
    this.scroll = scroll;
    this.pos = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
    this.verts = 0;
  }

  raw(pos, uv, col) {
    const b = this.verts;
    for (let i = 0; i < 4; i += 1) {
      this.pos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      this.uv.push(uv[i * 2], uv[i * 2 + 1]);
      this.col.push(col[0], col[1], col[2], col[3]);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.verts += 4;
  }

  quad(corners, u0, v0, u1, v1, color) {
    const pos = [];
    for (const c of corners) pos.push(c[0], c[1], c[2]);
    this.raw(pos, [u0, v0, u1, v0, u1, v1, u0, v1], color);
  }

  /** A tiled quad for long curtains: local v runs 0..repeat and wraps in the shader. */
  tiled(corners, u0, v0, u1, repeat, color) {
    const pos = [];
    for (const c of corners) pos.push(c[0], c[1], c[2]);
    this.raw(pos, [u0, v0, u1, v0, u1, v0 + repeat, u0, v0 + repeat], color);
  }

  empty() {
    return this.verts === 0;
  }

  data() {
    const out = new Float32Array(this.verts * 9);
    for (let i = 0; i < this.verts; i += 1) {
      out[i * 9 + 0] = this.pos[i * 3 + 0];
      out[i * 9 + 1] = this.pos[i * 3 + 1];
      out[i * 9 + 2] = this.pos[i * 3 + 2];
      out[i * 9 + 3] = this.uv[i * 2 + 0];
      out[i * 9 + 4] = this.uv[i * 2 + 1];
      out[i * 9 + 5] = this.col[i * 4 + 0];
      out[i * 9 + 6] = this.col[i * 4 + 1];
      out[i * 9 + 7] = this.col[i * 4 + 2];
      out[i * 9 + 8] = this.col[i * 4 + 3];
    }
    return { vertices: out, indices: new Uint32Array(this.idx) };
  }
}

function billboard(cx, cy, cz, right, up, size) {
  return [
    [cx - right.x * size - up.x * size, cy - right.y * size - up.y * size, cz - right.z * size - up.z * size],
    [cx + right.x * size - up.x * size, cy + right.y * size - up.y * size, cz + right.z * size - up.z * size],
    [cx + right.x * size + up.x * size, cy + right.y * size + up.y * size, cz + right.z * size + up.z * size],
    [cx - right.x * size + up.x * size, cy - right.y * size + up.y * size, cz - right.z * size + up.z * size],
  ];
}

export class Renderer {
  constructor(canvas) {
    const q = new URLSearchParams(window.location.search);
    this.flags = {
      aa: q.get('aa') !== '0',
      sky: q.get('sky') !== '0',
      terrain: q.get('terrain') !== '0',
      fx: q.get('fx') !== '0',
      chunks: q.get('chunks') !== '0',
      mips: q.get('mips') !== '0',
      aniso: q.get('aniso') !== '0',
    };
    const gl = canvas.getContext('webgl2', { antialias: this.flags.aa, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL2.');
    this.gl = gl;
    this.canvas = canvas;
    this.chunks = new Map();
    this.width = 0;
    this.height = 0;

    this.createResources();

    // A driver reset (a laptop waking up, a tab backgrounded for hours) must not leave a
    // dead canvas: hold the frame, then rebuild every mesh the moment the context is back.
    this.lost = false;
    this.onRestored = null;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      // Every GL object died with the old context, programs and VAOs included: rebuild the
      // lot, then re-mesh the world into the fresh buffers.
      this.chunks.clear();
      this.createResources();
      if (this.world) this.buildAll(this.world);
      if (this.onRestored) this.onRestored();
    });
  }

  /** Programs, uniforms, textures, VAOs and the GL state: everything a context owns. */
  createResources() {
    const gl = this.gl;
    this.skyProg = program(gl, SKY_VS, SKY_FS);
    this.terrainProg = program(gl, TERRAIN_VS, TERRAIN_FS);
    this.fxProg = program(gl, FX_VS, FX_FS);
    this.uniforms = {
      sky: this.collectUniforms(this.skyProg),
      terrain: this.collectUniforms(this.terrainProg),
      fx: this.collectUniforms(this.fxProg),
    };

    this.atlas = this.makeTexture(buildAtlas(), this.flags.mips);
    this.fxTexture = this.makeTexture(buildFxSheet(), false);

    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.fxVao = gl.createVertexArray();
    gl.bindVertexArray(this.fxVao);
    this.fxVbo = gl.createBuffer();
    this.fxIbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fxVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.fxIbo);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  collectUniforms(prog) {
    const gl = this.gl;
    const out = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i += 1) {
      const info = gl.getActiveUniform(prog, i);
      out[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return out;
  }

  makeTexture(canvas, mipmap) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    if (mipmap) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const aniso = this.flags.aniso ? gl.getExtension('EXT_texture_filter_anisotropic') : null;
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /** Mesh every chunk that holds terrain. The scan lives in mesher.js, so it happens once. */
  buildAll(world, onProgress) {
    this.world = world;
    if (!this.flags.chunks) return;
    for (const [cx, cy, cz] of listChunks(world)) {
      this.buildChunk(world, cx, cy, cz);
      if (onProgress) onProgress();
    }
  }

  buildChunk(world, cx, cy, cz) {
    const gl = this.gl;
    const key = chunkKey(cx, cy, cz);
    const data = meshChunk(world, cx, cy, cz);
    if (!data) {
      const old = this.chunks.get(key);
      if (old) {
        gl.deleteBuffer(old.vbo);
        gl.deleteBuffer(old.ibo);
        gl.deleteVertexArray(old.vao);
        this.chunks.delete(key);
      }
      return;
    }
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = { vao: gl.createVertexArray(), vbo: gl.createBuffer(), ibo: gl.createBuffer(), count: 0 };
      gl.bindVertexArray(chunk.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, chunk.vbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 40, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 40, 20);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 24);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 3, gl.FLOAT, false, 40, 28);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.ibo);
      gl.bindVertexArray(null);
      this.chunks.set(key, chunk);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, chunk.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
    chunk.count = data.indices.length;
    chunk.cx = cx;
    chunk.cy = cy;
    chunk.cz = cz;
  }

  markDirty(world, x, y, z) {
    const cx = Math.floor(x / CHUNK);
    const cy = Math.floor(y / CHUNK);
    const cz = Math.floor(z / CHUNK);
    this.buildChunk(world, cx, cy, cz);
    if (x % CHUNK === 0) this.buildChunk(world, cx - 1, cy, cz);
    if (x % CHUNK === CHUNK - 1) this.buildChunk(world, cx + 1, cy, cz);
    if (y % CHUNK === 0) this.buildChunk(world, cx, cy - 1, cz);
    if (y % CHUNK === CHUNK - 1) this.buildChunk(world, cx, cy + 1, cz);
    if (z % CHUNK === 0) this.buildChunk(world, cx, cy, cz - 1);
    if (z % CHUNK === CHUNK - 1) this.buildChunk(world, cx, cy, cz + 1);
  }

  resize() {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      this.canvas.width = w;
      this.canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }

  render(world, player, state) {
    if (this.lost) return;
    const gl = this.gl;
    this.world = world;
    this.resize();
    const aspect = this.width / Math.max(1, this.height);
    const fov = (state.fov ?? 72) * (Math.PI / 180);
    const eye = player.eye();
    const basis = player.basis();
    const view = lookAt(eye, basis.forward, basis.right, basis.up);
    const proj = perspective(fov, aspect, 0.08, 520);
    const vp = multiply(proj, view);

    const phase = state.dayPhase ?? 0.4;
    const angle = phase * Math.PI * 2;
    const elev = Math.sin(angle);
    const sunDir = { x: Math.cos(angle) * 0.55, y: elev, z: 0.83 };
    const sl = Math.hypot(sunDir.x, sunDir.y, sunDir.z) || 1;
    sunDir.x /= sl;
    sunDir.y /= sl;
    sunDir.z /= sl;
    const pal = paletteAt(elev);
    const sunColor = [pal.sun[0] * pal.sunI, pal.sun[1] * pal.sunI, pal.sun[2] * pal.sunI];
    const amb = [pal.amb * 0.94, pal.amb * 0.9, pal.amb * 1.0];
    const fogColor = pal.fog;
    const fogNear = 55;
    const fogFar = 235;
    const time = state.time ?? 0;

    gl.clearColor(fogColor[0], fogColor[1], fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky.
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.skyProg);
    const su = this.uniforms.sky;
    gl.uniform3f(su.uForward, basis.forward.x, basis.forward.y, basis.forward.z);
    gl.uniform3f(su.uRight, basis.right.x, basis.right.y, basis.right.z);
    gl.uniform3f(su.uUp, basis.up.x, basis.up.y, basis.up.z);
    gl.uniform3f(su.uSunDir, sunDir.x, sunDir.y, sunDir.z);
    gl.uniform3f(su.uSunColor, sunColor[0], sunColor[1], sunColor[2]);
    gl.uniform3f(su.uZenith, pal.zenith[0], pal.zenith[1], pal.zenith[2]);
    gl.uniform3f(su.uHorizon, pal.horizon[0], pal.horizon[1], pal.horizon[2]);
    gl.uniform3f(su.uHaze, pal.haze[0], pal.haze[1], pal.haze[2]);
    gl.uniform3f(su.uCamPos, eye.x, eye.y, eye.z);
    gl.uniform1f(su.uTanHalf, Math.tan(fov / 2));
    gl.uniform1f(su.uAspect, aspect);
    gl.uniform1f(su.uTime, time);
    gl.uniform1f(su.uNight, pal.night);
    gl.uniform1f(su.uDay, 1 - pal.night * 0.9);
    if (this.flags.sky) {
      gl.bindVertexArray(this.skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Terrain.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(this.terrainProg);
    const tu = this.uniforms.terrain;
    gl.uniformMatrix4fv(tu.uVP, false, vp);
    gl.uniform3f(tu.uEye, eye.x, eye.y, eye.z);
    gl.uniform1f(tu.uFogNear, fogNear);
    gl.uniform1f(tu.uFogFar, fogFar);
    gl.uniform3f(tu.uSunDir, sunDir.x, sunDir.y, sunDir.z);
    gl.uniform3f(tu.uSunColor, sunColor[0], sunColor[1], sunColor[2]);
    gl.uniform3f(tu.uSunTint, pal.sun[0] * 0.5, pal.sun[1] * 0.32, pal.sun[2] * 0.22);
    gl.uniform3f(tu.uAmbient, amb[0], amb[1], amb[2]);
    gl.uniform3f(tu.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
    gl.uniform1f(tu.uGlow, 0.55 + pal.night * 1.5);
    gl.uniform1i(tu.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);

    const planes = this.extractPlanes(vp);
    if (this.flags.terrain) {
      for (const chunk of this.chunks.values()) {
        if (!this.chunkVisible(chunk, planes)) continue;
        gl.bindVertexArray(chunk.vao);
        gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_INT, 0);
      }
    }

    const right = basis.right;
    const up = basis.up;
    const water = new Batch([0.5, 0.0, 0.5, 0.5], false, 1.6);
    const mist = new Batch([0.0, 0.0, 0.5, 0.5], false, 0.15);
    const glowAdd = new Batch([0.0, 0.0, 0.5, 0.5], true, 0.0);
    const sparkAdd = new Batch([0.0, 0.5, 0.5, 0.5], true, 0.0);
    const ringAdd = new Batch([0.5, 0.5, 0.5, 0.5], true, 0.0);

    // Waterfalls: two crossed curtains so they read from every angle.
    for (const fall of world.waterfalls) {
      const half = fall.width / 2;
      const y1 = fall.y;
      const y2 = fall.y - fall.length;
      const col = [0.68, 0.9, 0.94, 0.52];
      for (let axis = 0; axis < 2; axis += 1) {
        const dx = axis === 0 ? half : 0;
        const dz = axis === 0 ? 0 : half;
        water.tiled(
          [
            [fall.x - dx, y1, fall.z - dz],
            [fall.x + dx, y1, fall.z + dz],
            [fall.x + dx, y2, fall.z + dz],
            [fall.x - dx, y2, fall.z - dz],
          ],
          0.04, 0.02, 0.96, 12,
          col,
        );
      }
      mist.quad(
        [
          [fall.x - half * 2.2, y1 + 1.4, fall.z - half * 2.2],
          [fall.x + half * 2.2, y1 + 1.4, fall.z + half * 2.2],
          [fall.x + half * 2.2, y1 - 4.2, fall.z + half * 2.2],
          [fall.x - half * 2.2, y1 - 4.2, fall.z - half * 2.2],
        ],
        0, 0, 1, 1,
        [0.85, 0.96, 0.98, 0.16],
      );
    }

    // Sky-rifts: a breathing teal ring with a soft core, billboarded.
    for (const rift of world.rifts) {
      const pulse = 0.78 + 0.22 * Math.sin(time * 2.6 + rift.phase);
      const size = 3.15 * pulse;
      const corners = billboard(rift.x, rift.y, rift.z, right, up, size);
      ringAdd.quad(corners, 0, 0, 1, 1, [0.22, 1.0, 0.9, 0.72 * pulse]);
      const core = 1.35 * pulse;
      const coreCorners = billboard(rift.x, rift.y, rift.z, right, up, core);
      glowAdd.quad(coreCorners, 0, 0, 1, 1, [0.3, 1.0, 0.9, 0.34 * pulse]);
      // A faint horizontal halo, like heat off the rift.
      const halo = 4.6 * pulse;
      const haloCorners = billboard(rift.x, rift.y, rift.z, right, up, halo);
      glowAdd.quad(haloCorners, 0, 0, 1, 1, [0.15, 0.75, 0.7, 0.1 * pulse]);
    }

    // Drifting motes above unmined crystal veins.
    for (let i = 0; i < world.crystalSites.length; i += 1) {
      const site = world.crystalSites[i];
      if (!world.hasVein(Math.floor(site.x), Math.floor(site.y), Math.floor(site.z))) continue;
      const drift = Math.sin(time * 0.8 + i * 1.7) * 0.4;
      const bob = Math.cos(time * 1.1 + i * 2.3) * 0.35;
      const s = 0.5 + 0.16 * Math.sin(time * 3 + i);
      const x = site.x + drift;
      const y = site.y + bob;
      const z = site.z + Math.cos(time * 0.7 + i) * 0.4;
      sparkAdd.quad(billboard(x, y, z, right, up, s), 0, 0, 1, 1, [0.35, 1, 0.94, 0.5 + pal.night * 0.45]);
    }

    // The Sky Beacon's beam, once eight crystals are set in its socket.
    if (state.beaconLit) {
      const b = world.beacon;
      const baseY = b.beamY;
      const beamTop = 305;
      const beamCol = [1.0, 0.87, 0.58, 0.42];
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2 + time * 0.14;
        const dx = Math.cos(a) * 4.4;
        const dz = Math.sin(a) * 4.4;
        water.tiled(
          [
            [b.x - dx, baseY, b.z - dz],
            [b.x + dx, baseY, b.z + dz],
            [b.x + dx, beamTop, b.z + dz],
            [b.x - dx, beamTop, b.z - dz],
          ],
          0.04, 0.02, 0.96, 30,
          beamCol,
        );
      }
      const halo = 9 + 1.6 * Math.sin(time * 2.2);
      glowAdd.quad(billboard(b.x, baseY + 6, b.z, right, up, halo), 0, 0, 1, 1, [1.0, 0.86, 0.52, 0.5]);
      glowAdd.quad(billboard(b.x, baseY + 1.2, b.z, right, up, 15), 0, 0, 1, 1, [0.5, 1.0, 0.92, 0.22]);
      for (let i = 0; i < 3; i += 1) {
        const rise = ((time * 24 + i * 44) % 156) + 6;
        const y = baseY + rise;
        const s = 5.5 + i * 1.4;
        ringAdd.quad(
          [
            [b.x - s, y, b.z - s],
            [b.x + s, y, b.z + s],
            [b.x + s, y + 2.2, b.z + s],
            [b.x - s, y + 2.2, b.z - s],
          ],
          0, 0, 1, 1,
          [0.45, 1.0, 0.9, 0.4],
        );
      }
    }

    // The aimed block, drawn as a warm wireframe so it reads against the dusk underside.
    if (state.target) {
      const t = state.target;
      const x = t.x;
      const y = t.y;
      const z = t.z;
      const e = 0.004;
      const edges = [
        [x - e, y - e, z - e, x + 1 + e, y - e, z - e],
        [x - e, y + 1 + e, z - e, x + 1 + e, y + 1 + e, z - e],
        [x - e, y - e, z + 1 + e, x + 1 + e, y - e, z + 1 + e],
        [x - e, y + 1 + e, z + 1 + e, x + 1 + e, y + 1 + e, z + 1 + e],
        [x - e, y - e, z - e, x - e, y + 1 + e, z - e],
        [x + 1 + e, y - e, z - e, x + 1 + e, y + 1 + e, z - e],
        [x - e, y - e, z + 1 + e, x - e, y + 1 + e, z + 1 + e],
        [x + 1 + e, y - e, z + 1 + e, x + 1 + e, y + 1 + e, z + 1 + e],
        [x - e, y - e, z - e, x - e, y - e, z + 1 + e],
        [x + 1 + e, y - e, z - e, x + 1 + e, y - e, z + 1 + e],
        [x - e, y + 1 + e, z - e, x - e, y + 1 + e, z + 1 + e],
        [x + 1 + e, y + 1 + e, z - e, x + 1 + e, y + 1 + e, z + 1 + e],
      ];
      const col = [1.0, 0.94, 0.72, 0.85];
      const w = 0.022;
      for (const [ax, ay, az, bx, by, bz] of edges) {
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const len = Math.hypot(dx, dy, dz) || 1;
        let px = -dz / len;
        let py = 0;
        let pz = dx / len;
        const plen = Math.hypot(px, py, pz) || 1;
        px /= plen;
        pz /= plen;
        glowAdd.quad(
          [
            [ax - px * w, ay - py * w, az - pz * w],
            [bx - px * w, by - py * w, bz - pz * w],
            [bx + px * w, by + py * w, bz + pz * w],
            [ax + px * w, ay + py * w, az + pz * w],
          ],
          0, 0, 1, 1,
          col,
        );
        glowAdd.quad(
          [
            [ax, ay - w, az],
            [bx, by - w, bz],
            [bx, by + w, bz],
            [ax, ay + w, az],
          ],
          0, 0, 1, 1,
          [1.0, 0.94, 0.72, 0.55],
        );
      }
    }

    // Particles: block chips, flip sparks, landing dust.
    for (const p of state.particles ?? []) {
      const life = p.life / p.maxLife;
      const s = p.size * (0.45 + life * 0.8);
      const tint = p.color ?? [1, 1, 1];
      const batch = p.spark ? sparkAdd : glowAdd;
      batch.quad(billboard(p.x, p.y, p.z, right, up, s), 0, 0, 1, 1, [tint[0], tint[1], tint[2], Math.min(1, life * 1.9) * 0.9]);
    }

    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.useProgram(this.fxProg);
    const fu = this.uniforms.fx;
    gl.uniformMatrix4fv(fu.uVP, false, vp);
    gl.uniform3f(fu.uEye, eye.x, eye.y, eye.z);
    gl.uniform1f(fu.uFogNear, fogNear);
    gl.uniform1f(fu.uFogFar, fogFar);
    gl.uniform3f(fu.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
    gl.uniform1f(fu.uTime, time);
    gl.uniform1i(fu.uFx, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fxTexture);
    gl.bindVertexArray(this.fxVao);

    const draw = (batch) => {
      if (!this.flags.fx || batch.empty()) return;
      const data = batch.data();
      gl.uniform4f(fu.uTile, batch.tile[0], batch.tile[1], batch.tile[2], batch.tile[3]);
      gl.uniform1f(fu.uScroll, batch.scroll);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.fxVbo);
      gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.fxIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.DYNAMIC_DRAW);
      gl.blendFunc(gl.SRC_ALPHA, batch.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, data.indices.length, gl.UNSIGNED_INT, 0);
    };
    draw(water);
    draw(mist);
    draw(glowAdd);
    draw(sparkAdd);
    draw(ringAdd);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.depthMask(true);

    this.lastPalette = pal;
  }

  extractPlanes(m) {
    const planes = [];
    const add = (a, b, c, d) => planes.push({ a, b, c, d });
    add(m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);
    add(m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);
    add(m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);
    add(m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);
    add(m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]);
    add(m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]);
    return planes;
  }

  chunkVisible(chunk, planes) {
    const x = chunk.cx * CHUNK + CHUNK / 2;
    const y = chunk.cy * CHUNK + CHUNK / 2;
    const z = chunk.cz * CHUNK + CHUNK / 2;
    const r = CHUNK * 0.87;
    for (const p of planes) {
      if (p.a * x + p.b * y + p.c * z + p.d < -r) return false;
    }
    return true;
  }
}
