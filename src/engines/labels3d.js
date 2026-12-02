// 3D 竖排立体字：MapLibre 自定义 WebGL 图层（只在 3D 地图中使用，2D 兜底地图不加载）
// - 字形：构建时从思源黑体 Bold（Noto Sans SC，SIL OFL 1.1）中只取景点名称用到的字，轮廓存在 src/data/label-glyphs.json；
//   运行时用 earcut 三角化，挤出成带倒角的立体字，每个景点合并成一份网格，按需创建
// - 摆放：每个字一行竖排；超高层地标放在楼顶上方，其余悬浮在景点上方，并用细光柱连到地面
// - 朝向：绕竖直轴转向镜头方向，转动地图时略有滞后，能看到字的侧面与厚度
// - 避让：按优先级在屏幕上贪心摆放；缩放级别越高显示越多；远处、过小或镜头太平时渐隐
// - 夜间：类别色霓虹辉光（加色混合）；白天：实色立体字加柔和投影
import maplibregl from 'maplibre-gl';
import earcut from 'earcut';
import { ROUTES } from '../data/routes.js';

const LAYER_ID = 'poi-labels-3d';
const DEPTH = 0.22; // 挤出厚度（em）
const BEVEL = 0.018; // 倒角宽度（em）
const LINE = 1.04; // 竖排行距（em）
const FLOAT_EM = 3.4; // 悬浮字底部离地高度（em）
const ROOF_GAP_EM = 0.45; // 楼顶上方的间距（em）
const PAD = 0.5; // 辉光贴图四周留白（em）
const TEX_PX = 32; // 辉光贴图每 em 的像素数
const LIGHT = (() => {
  const v = [-0.35, 0.72, 0.6];
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
})();
const MIN_PITCH = 22;
const FULL_PITCH = 34;
const MAX_EM_PX = { mobile: 30, desktop: 34 };
// 字面相对镜头方向固定偏转约 15°，总能看到一侧的侧壁与厚度
const YAW_OFFSET = 0.26;

const TEXT_VS = `
attribute vec3 a_pos;
attribute vec3 a_normal;
uniform mat4 u_matrix;
varying vec3 v_normal;
void main() {
  v_normal = a_normal;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;
const TEXT_FS = `
precision mediump float;
uniform vec3 u_face;
uniform vec3 u_bevel;
uniform vec3 u_side;
uniform vec3 u_light;
uniform float u_glow;
uniform float u_alpha;
varying vec3 v_normal;
void main() {
  vec3 n = normalize(v_normal);
  float lambert = max(dot(n, u_light), 0.0);
  vec3 c;
  if (n.z > 0.95) c = u_face * mix(0.72 + 0.28 * lambert, 1.0, u_glow);
  else if (n.z > 0.4) c = u_bevel * (0.45 + 0.75 * lambert);
  else c = u_side * (0.5 + 0.5 * lambert);
  gl_FragColor = vec4(c * u_alpha, u_alpha);
}`;
const QUAD_VS = `
attribute vec2 a_uv;
uniform mat4 u_matrix;
uniform vec4 u_rect;
uniform float u_z;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(mix(u_rect.xy, u_rect.zw, a_uv), u_z, 1.0);
}`;
const QUAD_FS = `
precision mediump float;
uniform sampler2D u_tex;
uniform vec3 u_color;
uniform float u_alpha;
uniform float u_mode;
varying vec2 v_uv;
void main() {
  float a;
  if (u_mode < 0.5) {
    a = texture2D(u_tex, vec2(v_uv.x, 1.0 - v_uv.y)).a;
  } else {
    float edge = 1.0 - abs(v_uv.x * 2.0 - 1.0);
    a = edge * edge * mix(0.12, 1.0, v_uv.y);
  }
  a *= u_alpha;
  gl_FragColor = vec4(u_color * a, a);
}`;

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const scale = (a, k) => a.map((v) => v * k);

function mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

function compile(gl, vs, fs) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
    const n = gl.getActiveUniform(p, i).name;
    loc[n] = gl.getUniformLocation(p, n);
  }
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES) - 1; i >= 0; i--) {
    const n = gl.getActiveAttrib(p, i).name;
    loc[n] = gl.getAttribLocation(p, n);
  }
  return { p, loc };
}

// 字形轮廓：首点绝对坐标，其余为差值；返回以字身框中心为原点、以 em 为单位的点列
function decodeGlyph(g, box) {
  const cjk = g.a >= 900;
  const cx = cjk ? g.a / 2 : (g.b[0] + g.b[2]) / 2;
  const cy = cjk ? (box[0] + box[1]) / 2 : (g.b[1] + g.b[3]) / 2;
  return g.p.map((poly) =>
    poly.map((ring) => {
      const pts = [];
      let x = 0;
      let y = 0;
      for (let i = 0; i < ring.length; i += 2) {
        x = i ? x + ring[i] : ring[i];
        y = i ? y + ring[i + 1] : ring[i + 1];
        pts.push([(x - cx) / 1000, (y - cy) / 1000]);
      }
      return pts;
    }),
  );
}

// 挤出：正面（倒角内缩）+ 45° 倒角 + 侧壁；背面始终朝外，不生成
function extrude(polys, oy, out) {
  const { pos, idx } = out;
  const vert = (x, y, z, nx, ny, nz) => {
    pos.push(x, y + oy, z, nx, ny, nz);
    return pos.length / 6 - 1;
  };
  for (const rings of polys) {
    const normals = rings.map((ring) =>
      ring.map((p, i) => {
        const q = ring[(i + 1) % ring.length];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
      }),
    );
    const insets = rings.map((ring, k) =>
      ring.map((p, i) => {
        const a = normals[k][(i + ring.length - 1) % ring.length];
        const b = normals[k][i];
        let mx = a[0] + b[0];
        let my = a[1] + b[1];
        const ml = Math.hypot(mx, my) || 1;
        mx /= ml;
        my /= ml;
        const d = BEVEL / Math.max(0.5, mx * b[0] + my * b[1]);
        return [p[0] - mx * d, p[1] - my * d];
      }),
    );
    const flat = [];
    const holes = [];
    insets.forEach((r, k) => {
      if (k) holes.push(flat.length / 2);
      for (const p of r) flat.push(p[0], p[1]);
    });
    const base = pos.length / 6;
    for (let i = 0; i < flat.length; i += 2) vert(flat[i], flat[i + 1], 0, 0, 0, 1);
    for (const t of earcut(flat, holes, 2)) idx.push(base + t);
    rings.forEach((ring, k) => {
      const ins = insets[k];
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        const [nx, ny] = normals[k][i];
        const b = 0.7071;
        const a0 = vert(ins[i][0], ins[i][1], 0, nx * b, ny * b, b);
        const a1 = vert(ins[j][0], ins[j][1], 0, nx * b, ny * b, b);
        const a2 = vert(ring[j][0], ring[j][1], -BEVEL, nx * b, ny * b, b);
        const a3 = vert(ring[i][0], ring[i][1], -BEVEL, nx * b, ny * b, b);
        idx.push(a0, a1, a2, a0, a2, a3);
        const s0 = vert(ring[i][0], ring[i][1], -BEVEL, nx, ny, 0);
        const s1 = vert(ring[j][0], ring[j][1], -BEVEL, nx, ny, 0);
        const s2 = vert(ring[j][0], ring[j][1], -DEPTH, nx, ny, 0);
        const s3 = vert(ring[i][0], ring[i][1], -DEPTH, nx, ny, 0);
        idx.push(s0, s1, s2, s0, s2, s3);
      }
    });
  }
}

export function createLabels3d(map, { pois, categories, container, isMobile, theme: theme0, fx: fx0, onChange }) {
  const CAT = Object.fromEntries(categories.map((c) => [c.id, c]));
  const ROUTE_STOPS = new Set(ROUTES.flatMap((r) => r.steps.map((s) => s.id)));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EM_PX = isMobile ? 21 : 24;
  const CAP_PX = isMobile ? MAX_EM_PX.mobile : MAX_EM_PX.desktop;
  const MAX = { high: isMobile ? 22 : 36, low: 8 };

  let theme = theme0;
  let fx = fx0;
  let hidden = false;
  let selected = null;
  let routeIds = null;
  let filter = null;
  // 顶部搜索栏与底部面板遮住的区域，字落在里面就不占用避让名额
  let insets = { top: 0, bottom: 0, left: 0 };
  let reveal = 0;
  let yaw = null;
  let lastFrame = 0;
  let lastDeclutter = 0;
  let mvp = null;
  let shownClass = false;
  let shownSig = '';
  const perf = { frames: 0, ms: 0, drawn: 0 };
  let glyphData = null;
  let gl = null;
  let prog = null;
  let quad = null;
  let quadBuf = null;

  const labels = pois.map((p, i) => {
    const text = [...(p.label || p.name.replace(/（.*$/, ''))];
    const c = rgb(CAT[p.cat].color);
    const merc = maplibregl.MercatorCoordinate.fromLngLat([p.lng, p.lat], 0);
    return {
      id: p.id,
      p,
      i,
      text,
      c,
      top: p.top || 0,
      merc,
      mpu: merc.meterInMercatorCoordinateUnits(),
      a: 0,
      target: 0,
      fade: 0,
      box: null,
      mesh: null,
      tex: null,
    };
  });
  const byId = new Map(labels.map((l) => [l.id, l]));

  function priority(l) {
    if (l.id === selected) return 0;
    if (routeIds?.has(l.id)) return 1;
    if (l.top || l.p.cat === 'landmark') return 2;
    if (ROUTE_STOPS.has(l.id)) return 3;
    return l.i < 38 ? 4 : 5;
  }
  function eligible(l, zoom) {
    if (filter && !filter.has(l.id) && l.id !== selected) return false;
    const pr = priority(l);
    if (pr <= 1) return true;
    if (routeIds) return false;
    if (fx === 'low') return pr <= 2 && zoom >= 12;
    if (pr <= 3) return zoom >= 11.6;
    if (pr === 4) return zoom >= 14;
    return zoom >= 15;
  }

  /* ---------- 网格与贴图（按需创建） ---------- */
  const decoded = new Map();
  function glyphRings(ch) {
    if (!decoded.has(ch)) decoded.set(ch, decodeGlyph(glyphData.glyphs[ch], glyphData.box));
    return decoded.get(ch);
  }
  const rowY = (i, n) => (n - 1 - i) * LINE + LINE / 2;

  function buildMesh(l) {
    const out = { pos: [], idx: [] };
    l.text.forEach((ch, i) => {
      if (glyphData.glyphs[ch]) extrude(glyphRings(ch), rowY(i, l.text.length), out);
    });
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out.pos), gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(out.idx), gl.STATIC_DRAW);
    l.mesh = { vbo, ibo, count: out.idx.length };
  }

  // 辉光/投影贴图：用同一份字形轮廓画出模糊的字形（只保留阴影，字形本身画在画布外）
  function buildTexture(l) {
    const n = l.text.length;
    const w = Math.ceil((1 + 2 * PAD) * TEX_PX);
    const h = Math.ceil((n * LINE + 2 * PAD) * TEX_PX);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    const path = new Path2D();
    l.text.forEach((ch, i) => {
      if (!glyphData.glyphs[ch]) return;
      const oy = rowY(i, n);
      for (const rings of glyphRings(ch)) {
        for (const ring of rings) {
          ring.forEach(([x, y], k) => {
            const px = (x + 0.5 + PAD) * TEX_PX;
            const py = (n * LINE + PAD - (y + oy)) * TEX_PX;
            if (k) path.lineTo(px, py);
            else path.moveTo(px, py);
          });
          path.closePath();
        }
      }
    });
    const OFF = 4096;
    g.translate(-OFF, 0);
    g.shadowOffsetX = OFF;
    g.shadowColor = '#fff';
    g.shadowBlur = TEX_PX * 0.38;
    g.fill(path);
    g.shadowBlur = TEX_PX * 0.14;
    g.fill(path);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    l.tex = tex;
  }

  /* ---------- 摆放 ---------- */
  function camera() {
    const zoom = map.getZoom();
    const lat = map.getCenter().lat;
    const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
    return { zoom, pitch: map.getPitch(), mpp, grow: Math.max(0, Math.min(1, (zoom - 13) / 1.6)) };
  }

  // 景点字的模型矩阵：局部坐标（em，x 向右、y 向上、z 朝向镜头）→ 墨卡托坐标。
  // 字号按地图中心的比例尺取一个统一的世界尺寸，因此近大远小；k 用来把离镜头太近的字缩小
  function place(l, cam, k = 1) {
    const emM = EM_PX * cam.mpp * (l.id === selected ? 1.3 : 1) * k;
    const roof = l.top * cam.grow;
    const baseM = Math.max(roof + ROOF_GAP_EM * emM, FLOAT_EM * emM);
    const s = emM * l.mpu;
    const cb = Math.cos(yaw + YAW_OFFSET);
    const sb = Math.sin(yaw + YAW_OFFSET);
    const m = new Float64Array([cb * s, sb * s, 0, 0, 0, 0, s, 0, -sb * s, cb * s, 0, 0, l.merc.x, l.merc.y, baseM * l.mpu, 1]);
    return { m: mul(mvp, m), standEm: roof / emM - baseM / emM, baseM, roof };
  }

  function screenBox(M, n, w, h) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const H = n * LINE;
    for (const [x, y] of [
      [-0.55, -0.05],
      [0.55, -0.05],
      [-0.55, H + 0.05],
      [0.55, H + 0.05],
    ]) {
      const cw = M[3] * x + M[7] * y + M[15];
      if (cw <= 1e-6) return null;
      const sx = ((M[0] * x + M[4] * y + M[12]) / cw + 1) * 0.5 * w;
      const sy = (1 - (M[1] * x + M[5] * y + M[13]) / cw) * 0.5 * h;
      x0 = Math.min(x0, sx);
      y0 = Math.min(y0, sy);
      x1 = Math.max(x1, sx);
      y1 = Math.max(y1, sy);
    }
    return [x0, y0, x1, y1];
  }

  // 摆放 + 屏幕包围盒；离镜头太近、在屏幕上过大的字按比例缩小
  function layout(l, cam, w, h) {
    let pl = place(l, cam);
    let box = screenBox(pl.m, l.text.length, w, h);
    if (!box) return null;
    let emPx = (box[3] - box[1]) / (l.text.length * LINE);
    const cap = CAP_PX * (l.id === selected ? 1.3 : 1);
    if (emPx > cap) {
      pl = place(l, cam, cap / emPx);
      box = screenBox(pl.m, l.text.length, w, h);
      if (!box) return null;
      emPx = cap;
    }
    return { ...pl, box, emPx };
  }

  function declutter(cam, w, h) {
    const cands = labels.filter((l) => eligible(l, cam.zoom)).sort((a, b) => priority(a) - priority(b) || a.i - b.i);
    const placed = [];
    const limit = MAX[fx];
    const MX = 6;
    const MY = 14;
    for (const l of labels) l.target = 0;
    for (const l of cands) {
      const lay = layout(l, cam, w, h);
      if (!lay) continue;
      const { box, emPx } = lay;
      if (box[2] < insets.left - 10 || box[0] > w + 10 || box[3] < insets.top + 12 || box[1] > h - insets.bottom - 12) continue;
      if (emPx < 8 && l.id !== selected) continue;
      if (l.id !== selected && placed.length >= limit) continue;
      if (l.id !== selected && placed.some((b) => box[0] < b[2] + MX && box[2] > b[0] - MX && box[1] < b[3] + MY && box[3] > b[1] - MY)) continue;
      placed.push(box);
      l.target = 1;
    }
  }

  /* ---------- 渲染 ---------- */
  function colors(l) {
    const emph = l.id === selected;
    if (theme === 'night') {
      return {
        face: mix(l.c, [1, 1, 1], emph ? 0.88 : 0.8),
        bevel: mix(l.c, [1, 1, 1], 0.55),
        side: scale(l.c, 0.62),
        glow: 1,
        halo: l.c,
        haloA: emph ? 1.15 : 0.78,
        stem: mix(l.c, [1, 1, 1], 0.25),
        stemA: emph ? 1 : 0.7,
      };
    }
    return {
      face: mix(l.c, [1, 1, 1], 0.04),
      bevel: mix(l.c, [1, 1, 1], 0.6),
      side: mix(scale(l.c, 0.72), [1, 1, 1], 0.1),
      glow: 0.5,
      halo: [0.05, 0.08, 0.17],
      haloA: emph ? 0.5 : 0.4,
      stem: scale(l.c, 0.8),
      stemA: emph ? 0.85 : 0.55,
    };
  }

  function drawLabel(l, M, standEm, alpha, onTop) {
    const col = colors(l);
    const n = l.text.length;
    gl.depthMask(false);
    if (onTop) gl.disable(gl.DEPTH_TEST);
    else gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // 辉光 / 投影
    gl.useProgram(quad.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(quad.loc.a_uv);
    gl.vertexAttribPointer(quad.loc.a_uv, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(quad.loc.u_matrix, false, new Float32Array(M));
    if (l.tex && fx === 'high') {
      const night = theme === 'night';
      const dx = night ? 0 : 0.07;
      const dy = night ? 0 : -0.09;
      gl.blendFunc(gl.ONE, night ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, l.tex);
      gl.uniform1i(quad.loc.u_tex, 0);
      gl.uniform1f(quad.loc.u_mode, 0);
      gl.uniform4f(quad.loc.u_rect, -0.5 - PAD + dx, -PAD + dy, 0.5 + PAD + dx, n * LINE + PAD + dy);
      gl.uniform1f(quad.loc.u_z, -DEPTH - 0.04);
      gl.uniform3fv(quad.loc.u_color, col.halo);
      gl.uniform1f(quad.loc.u_alpha, col.haloA * alpha);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // 光柱：从地面（或楼顶）连到字的底部
    if (standEm < -0.3) {
      const w = l.id === selected ? 0.09 : 0.06;
      gl.blendFunc(gl.ONE, theme === 'night' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(quad.loc.u_mode, 1);
      gl.uniform4f(quad.loc.u_rect, -w, standEm, w, -0.12);
      gl.uniform1f(quad.loc.u_z, -DEPTH / 2);
      gl.uniform3fv(quad.loc.u_color, col.stem);
      gl.uniform1f(quad.loc.u_alpha, col.stemA * alpha);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disableVertexAttribArray(quad.loc.a_uv);
    // 立体字
    gl.useProgram(prog.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, l.mesh.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.mesh.ibo);
    gl.enableVertexAttribArray(prog.loc.a_pos);
    gl.enableVertexAttribArray(prog.loc.a_normal);
    gl.vertexAttribPointer(prog.loc.a_pos, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(prog.loc.a_normal, 3, gl.FLOAT, false, 24, 12);
    gl.uniformMatrix4fv(prog.loc.u_matrix, false, new Float32Array(M));
    gl.uniform3fv(prog.loc.u_face, col.face);
    gl.uniform3fv(prog.loc.u_bevel, col.bevel);
    gl.uniform3fv(prog.loc.u_side, col.side);
    gl.uniform3fv(prog.loc.u_light, LIGHT);
    gl.uniform1f(prog.loc.u_glow, col.glow);
    if (onTop) gl.enable(gl.DEPTH_TEST);
    if (alpha >= 0.99 && !onTop) {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform1f(prog.loc.u_alpha, 1);
      gl.drawElements(gl.TRIANGLES, l.mesh.count, gl.UNSIGNED_SHORT, 0);
    } else {
      // 半透明（渐隐中）或置顶：先只写深度，再按深度只画最前面的一层，避免看到字的内侧。
      // 选中的字最后绘制，清掉深度后不会被建筑遮挡
      gl.depthMask(true);
      if (onTop) gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      gl.depthFunc(gl.LEQUAL);
      gl.drawElements(gl.TRIANGLES, l.mesh.count, gl.UNSIGNED_SHORT, 0);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.depthFunc(gl.EQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(prog.loc.u_alpha, alpha);
      gl.drawElements(gl.TRIANGLES, l.mesh.count, gl.UNSIGNED_SHORT, 0);
      gl.depthFunc(gl.LEQUAL);
    }
    gl.disableVertexAttribArray(prog.loc.a_pos);
    gl.disableVertexAttribArray(prog.loc.a_normal);
  }

  const layer = {
    id: LAYER_ID,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, context) {
      gl = context;
      prog = compile(gl, TEXT_VS, TEXT_FS);
      quad = compile(gl, QUAD_VS, QUAD_FS);
      quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    },
    onRemove() {
      for (const l of labels) {
        if (l.mesh) {
          gl.deleteBuffer(l.mesh.vbo);
          gl.deleteBuffer(l.mesh.ibo);
        }
        if (l.tex) gl.deleteTexture(l.tex);
        l.mesh = l.tex = null;
      }
    },
    render(_gl, options) {
      const now = performance.now();
      const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
      lastFrame = now;
      // 开场的地球投影下不画；清掉上一帧的包围盒，避免点到看不见的字
      if (map.getProjection?.()?.type === 'globe') {
        for (const l of labels) l.box = null;
        if (shownClass) {
          shownClass = false;
          container.classList.remove('labels3d-on');
        }
        return;
      }
      // mainMatrix 把 0–1 的墨卡托坐标（z 与水平同单位）投影到裁剪空间；modelViewProjectionMatrix 用的是世界像素单位
      mvp = options.defaultProjectionData.mainMatrix;
      const cam = camera();
      const bearing = (map.getBearing() * Math.PI) / 180;
      const tau = reduceMotion || fx === 'low' ? 0 : 0.3;
      if (yaw === null || !tau) yaw = bearing;
      else {
        const d = Math.atan2(Math.sin(bearing - yaw), Math.cos(bearing - yaw));
        yaw += d * (1 - Math.exp(-dt / tau));
        if (Math.abs(d) < 0.002) yaw = bearing;
      }
      const canvas = map.getCanvas();
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (now - lastDeclutter > (fx === 'low' ? 300 : 120)) {
        lastDeclutter = now;
        declutter(cam, w, h);
      }
      const pitchK = smooth(MIN_PITCH, FULL_PITCH, cam.pitch);
      const fadeStep = reduceMotion ? 1 : dt / 0.25;
      reveal = hidden ? 0 : Math.min(1, reveal + (reduceMotion ? 1 : dt / 0.6));
      let animating = Math.abs(yaw - bearing) > 0.002 || (reveal > 0 && reveal < 1);
      let built = 0;
      const draw = [];
      for (const l of labels) {
        const next = l.target > l.a ? Math.min(l.target, l.a + fadeStep) : Math.max(l.target, l.a - fadeStep);
        if (next !== l.a) animating = true;
        l.a = next;
        l.box = null;
        l.fade = 0;
        if (l.a <= 0.01 || pitchK <= 0 || reveal <= 0) continue;
        const lay = layout(l, cam, w, h);
        if (!lay) continue;
        const { m, standEm, box, emPx } = lay;
        l.base = lay.baseM;
        l.roof = lay.roof;
        l.fade = l.a * pitchK * reveal * (l.id === selected ? 1 : smooth(8, 12, emPx));
        if (l.fade <= 0.01) continue;
        l.box = box;
        if (!l.mesh) {
          if (built >= 4) {
            animating = true;
            continue;
          }
          buildMesh(l);
          built++;
        }
        if (!l.tex && fx === 'high' && built < 4) {
          buildTexture(l);
          built++;
        }
        draw.push({ l, m, standEm });
      }
      // 远处的先画；选中的最后画并置顶
      draw.sort((a, b) => (a.l.id === selected) - (b.l.id === selected) || b.m[15] - a.m[15]);
      for (const d of draw) drawLabel(d.l, d.m, d.standEm, d.l.fade, d.l.id === selected);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      const on = draw.length > 0 && pitchK > 0.5;
      if (on !== shownClass) {
        shownClass = on;
        container.classList.toggle('labels3d-on', on);
      }
      const sig = draw.filter((d) => d.l.fade > 0.5).map((d) => d.l.id).join();
      if (sig !== shownSig) {
        shownSig = sig;
        setTimeout(() => onChange?.(), 0);
      }
      if (animating) map.triggerRepaint();
      perf.frames++;
      perf.ms += performance.now() - now;
      perf.drawn += draw.length;
    },
  };

  const ready = import('../data/label-glyphs.json')
    .then((m) => {
      glyphData = m.default;
      map.addLayer(layer);
      return true;
    })
    .catch((err) => {
      console.warn('3D 立体字加载失败，继续使用普通标记', err);
      return false;
    });

  const repaint = () => {
    lastDeclutter = 0;
    map.triggerRepaint();
  };

  function pick(point) {
    let hit = null;
    for (const l of labels) {
      if (!l.box || l.fade < 0.4) continue;
      const [x0, y0, x1, y1] = l.box;
      if (point.x >= x0 - 6 && point.x <= x1 + 6 && point.y >= y0 - 6 && point.y <= y1 + 6) {
        if (!hit || priority(l) < priority(hit)) hit = l;
      }
    }
    return hit?.id || null;
  }

  // 当前显示的立体字在屏幕上的范围（DOM 图钉据此让位）
  const boxes = () => new Map(labels.filter((l) => l.box && l.fade > 0.5).map((l) => [l.id, l.box]));

  return {
    // 供冒烟测试控制镜头
    map,
    ready,
    pick,
    boxes,
    setInsets(next) {
      insets = { top: next.top || 0, bottom: next.bottom || 0, left: next.left || 0 };
      repaint();
    },
    setFilter(ids) {
      filter = ids;
      repaint();
    },
    setSelected(id) {
      selected = id;
      const l = byId.get(id);
      if (l) l.target = 1;
      repaint();
    },
    setRoute(ids) {
      routeIds = ids ? new Set(ids) : null;
      repaint();
    },
    setTheme(th) {
      theme = th;
      repaint();
    },
    setFx(level) {
      fx = level;
      repaint();
    },
    setHidden(v) {
      hidden = v;
      if (v) reveal = 0;
      repaint();
    },
    // 供冒烟测试读取当前状态
    state: () => ({
      ready: !!glyphData,
      theme,
      fx,
      selected,
      halos: fx === 'high',
      visible: labels
        .filter((l) => l.box && l.fade > 0.5)
        .map((l) => ({ id: l.id, box: l.box.map(Math.round), top: l.top, roof: Math.round(l.roof), base: Math.round(l.base), sel: l.id === selected })),
      frames: perf.frames,
      avgMs: perf.frames ? +(perf.ms / perf.frames).toFixed(2) : 0,
      avgDrawn: perf.frames ? +(perf.drawn / perf.frames).toFixed(1) : 0,
    }),
  };
}
