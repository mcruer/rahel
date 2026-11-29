// Drawing for the water sort game: bottle geometry, liquid that stays level
// when a bottle tilts, stone shells, curtains, and particles.
//
// Coordinates are CSS pixels with y pointing down. A bottle is described in
// its own "local" coordinates with the origin at the centre of its mouth.

import { makeRng } from '../shared/rng.js';

// Twelve colours chosen to be far apart from each other. "ink" is the colour
// used for the optional symbol drawn on top of the liquid.
export const PALETTE = {
  a: { fill: '#e8414a', ink: '#ffffff', symbol: 'circle' },
  b: { fill: '#ff9b2f', ink: '#5a2a00', symbol: 'triangle' },
  c: { fill: '#ffdc3f', ink: '#5c4a00', symbol: 'star' },
  d: { fill: '#86de5b', ink: '#1f4a0c', symbol: 'plus' },
  e: { fill: '#1d9a57', ink: '#ffffff', symbol: 'square' },
  f: { fill: '#43d3e3', ink: '#0b4249', symbol: 'wave' },
  g: { fill: '#3b7cec', ink: '#ffffff', symbol: 'diamond' },
  h: { fill: '#8c4fe2', ink: '#ffffff', symbol: 'heart' },
  i: { fill: '#ff7cc4', ink: '#5e0f3a', symbol: 'ring' },
  j: { fill: '#8d5a2b', ink: '#ffffff', symbol: 'cross' },
  k: { fill: '#f3efe6', ink: '#4a4a4a', symbol: 'moon' },
  l: { fill: '#9aa3ad', ink: '#24292e', symbol: 'bars' },
};
const HIDDEN_FILL = '#3a3f5c';

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export function makeGeometry(s, cap = 4) {
  const w = 42 * s;
  const hw = w / 2;
  const layerH = 33 * s;
  const head = 17 * s;
  const H = cap * layerH + head;
  const glass = 2.6 * s;
  const pts = [
    [-hw, 0],
    [hw, 0],
  ];
  const seg = 16;
  for (let i = 0; i <= seg; i++) {
    const a = Math.PI * i / seg;
    pts.push([hw * Math.cos(a), H - hw + hw * Math.sin(a)]);
  }
  const unit = (polyArea(pts) - w * head) / cap;
  return {
    s,
    cap,
    w,
    hw,
    layerH,
    head,
    H,
    glass,
    pts,
    unit,
    outerW: w + 2 * glass + 6 * s,
    outerH: H + glass + 8 * s,
    rimH: 6 * s,
    liftPx: 22 * s,
  };
}

function polyArea(p) {
  let sum = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

// The part of polygon p that lies below the horizontal line y = h.
function clipBelow(p, h) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const ina = a[1] >= h;
    const inb = b[1] >= h;
    if (ina) out.push(a);
    if (ina !== inb) {
      const t = (h - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, h]);
    }
  }
  return out;
}

// The height of the liquid surface that holds `area` of liquid in polygon p.
function levelFor(p, area) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const q of p) {
    if (q[1] < minY) minY = q[1];
    if (q[1] > maxY) maxY = q[1];
  }
  if (area <= 0) return maxY;
  let lo = minY;
  let hi = maxY;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (polyArea(clipBelow(p, mid)) > area) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// A pose says where a bottle is: the local point `pivot` is drawn at world
// point (x, y), and the bottle is rotated by `angle` radians around it.
export function restPose(x, y) {
  return { x, y, angle: 0, px: 0, py: 0 };
}

export function toWorld(pose, lx, ly) {
  const dx = lx - pose.px;
  const dy = ly - pose.py;
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  return [pose.x + dx * c - dy * s, pose.y + dx * s + dy * c];
}

function worldPoly(geo, pose) {
  return geo.pts.map((q) => toWorld(pose, q[0], q[1]));
}

// The tilt at which liquid of `units` layers just reaches the lip, when the
// bottle tips toward direction d (+1 to the right, -1 to the left).
const lipCache = new Map();
export function lipAngle(geo, units, d) {
  const key = `${geo.s.toFixed(4)}:${units.toFixed(3)}`;
  let a = lipCache.get(key);
  if (a === undefined) {
    const area = units * geo.unit;
    let lo = 0;
    let hi = Math.PI / 2;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      const pose = { x: 0, y: 0, angle: mid, px: geo.hw, py: 0 };
      const below = polyArea(clipBelow(worldPoly(geo, pose), 0));
      if (below > area) lo = mid;
      else hi = mid;
    }
    a = (lo + hi) / 2;
    if (lipCache.size > 4000) lipCache.clear();
    lipCache.set(key, a);
  }
  return a * d;
}

// Where the liquid surface sits (world y) for a bottle at rest.
export function surfaceY(geo, x, y, units) {
  return levelFor(worldPoly(geo, restPose(x, y)), units * geo.unit);
}

function bottlePath(ctx, geo, expand = 0, close = true) {
  const hw = geo.hw + expand;
  ctx.beginPath();
  ctx.moveTo(-hw, 0);
  ctx.arc(0, geo.H - geo.hw, hw, Math.PI, 0, true);
  ctx.lineTo(hw, 0);
  if (close) ctx.closePath();
}

function applyPose(ctx, dpr, pose) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.angle);
  ctx.translate(-pose.px, -pose.py);
}

// ---------------------------------------------------------------------------
// Bottle drawing
// ---------------------------------------------------------------------------

// bands: [{ c: colour letter or '?', amt: layers }] from bottom to top.
// opts: { selected, symbols, cork (0..1), glow (0..1), flash (0..1) }
export function drawBottle(ctx, dpr, geo, pose, bands, opts = {}) {
  ctx.save();
  // Glass interior tint.
  applyPose(ctx, dpr, pose);
  bottlePath(ctx, geo);
  const glassTint = ctx.createLinearGradient(-geo.hw, 0, geo.hw, 0);
  glassTint.addColorStop(0, 'rgba(156,223,221,0.18)');
  glassTint.addColorStop(0.26, 'rgba(178,232,222,0.05)');
  glassTint.addColorStop(0.78, 'rgba(5,20,26,0.13)');
  glassTint.addColorStop(1, 'rgba(164,236,226,0.11)');
  ctx.fillStyle = glassTint;
  ctx.fill();
  ctx.clip();

  // Liquid: horizontal bands in world space, clipped to the bottle.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const poly = worldPoly(geo, pose);
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const q of poly) {
    if (q[0] < minX) minX = q[0];
    if (q[0] > maxX) maxX = q[0];
    if (q[1] > maxY) maxY = q[1];
  }
  let cum = 0;
  let below = maxY + 2;
  let topSurface = null;
  let topColor;
  for (const band of bands) {
    if (band.amt <= 0.0005) continue;
    cum += band.amt;
    const h = levelFor(poly, cum * geo.unit);
    topColor = band.c === '?' ? HIDDEN_FILL : PALETTE[band.c].fill;
    ctx.fillStyle = topColor;
    ctx.fillRect(minX - 2, h, maxX - minX + 4, below - h + 0.6);
    below = h;
    topSurface = h;
  }
  const tilt = Math.abs(pose.angle);
  if (topSurface !== null) {
    const liquidShade = ctx.createLinearGradient(minX, 0, maxX, 0);
    liquidShade.addColorStop(0, 'rgba(7,24,31,0.36)');
    liquidShade.addColorStop(0.23, 'rgba(255,255,255,0.17)');
    liquidShade.addColorStop(0.55, 'rgba(255,255,255,0)');
    liquidShade.addColorStop(1, 'rgba(7,24,31,0.34)');
    ctx.fillStyle = liquidShade;
    ctx.fillRect(minX - 2, topSurface, maxX - minX + 4, maxY - topSurface + 2);

    // Show the top of the cylinder at rest. As it tilts, flatten the
    // highlight onto the horizontal liquid surface used for the pour.
    const depth = Math.max(0, 1 - tilt / 0.2);
    if (depth > 0) {
      const [x] = axisPoint(pose, topSurface);
      ctx.beginPath();
      ctx.ellipse(x, topSurface, geo.hw, 3.4 * geo.s * depth, 0, 0, Math.PI * 2);
      ctx.fillStyle = topColor;
      ctx.fill();
      ctx.fillStyle = 'rgba(234,255,241,0.22)';
      ctx.fill();
    }
    ctx.fillStyle = `rgba(234,255,241,${0.16 * (1 - depth)})`;
    ctx.fillRect(minX - 2, topSurface, maxX - minX + 4, 1.5 * geo.s);
  }

  // Symbols and "?" marks, only while the bottle is close to upright.
  if (tilt < 0.3) {
    const alpha = 1 - tilt / 0.3;
    let acc = 0;
    for (const band of bands) {
      const whole = Math.round(band.amt);
      const showMark = band.c === '?' || opts.symbols;
      if (showMark && band.amt > 0.5) {
        for (let k = 0; k < whole; k++) {
          const mid = acc + k + 0.5;
          if (mid > acc + band.amt) break;
          const hy = levelFor(poly, mid * geo.unit);
          const pt = axisPoint(pose, hy);
          ctx.globalAlpha = alpha;
          if (band.c === '?') drawQuestion(ctx, pt[0], hy, geo.s);
          else drawSymbol(ctx, PALETTE[band.c].symbol, pt[0], hy, 8.5 * geo.s, PALETTE[band.c].ink);
          ctx.globalAlpha = 1;
        }
      }
      acc += band.amt;
    }
  }

  if (opts.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${0.5 * opts.flash})`;
    ctx.fillRect(minX - 2, poly.reduce((m, q) => Math.min(m, q[1]), Infinity), maxX - minX + 4, maxY);
  }
  ctx.restore();

  // Paint the glass reflections in bottle coordinates so they turn with it.
  ctx.save();
  applyPose(ctx, dpr, pose);
  drawGlass(ctx, geo, opts);
  if (opts.cork > 0) drawCork(ctx, geo, opts.cork);
  ctx.restore();
}

function drawGlass(ctx, geo, opts) {
  const { hw, glass, rimH, H, s } = geo;
  const edge = ctx.createLinearGradient(-hw, 0, hw, 0);
  edge.addColorStop(0, 'rgba(247,225,183,0.88)');
  edge.addColorStop(0.24, 'rgba(222,249,232,0.58)');
  edge.addColorStop(0.55, 'rgba(209,237,221,0.33)');
  edge.addColorStop(1, 'rgba(218,245,240,0.75)');
  if (opts.selected || opts.glow > 0) {
    ctx.shadowColor = opts.glow > 0 ? `rgba(255,236,150,${0.9 * opts.glow})` : 'rgba(160,224,211,0.8)';
    ctx.shadowBlur = 14 * s;
  }
  bottlePath(ctx, geo, glass * 0.46, false);
  ctx.lineWidth = glass * 0.75;
  ctx.lineCap = 'round';
  ctx.strokeStyle = opts.selected ? '#dcfff5' : edge;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.save();
  bottlePath(ctx, geo);
  ctx.clip();
  const shine = ctx.createLinearGradient(-hw, 0, hw, 0);
  shine.addColorStop(0.06, 'transparent');
  shine.addColorStop(0.13, 'rgba(234,255,247,0.46)');
  shine.addColorStop(0.23, 'transparent');
  shine.addColorStop(0.79, 'transparent');
  shine.addColorStop(0.91, 'rgba(221,250,248,0.22)');
  shine.addColorStop(0.99, 'transparent');
  ctx.fillStyle = shine;
  ctx.fillRect(-hw, rimH * 0.28, 2 * hw, H);

  const base = ctx.createLinearGradient(0, H - hw * 0.72, 0, H);
  base.addColorStop(0, 'transparent');
  base.addColorStop(0.67, 'rgba(7,24,31,0.26)');
  base.addColorStop(1, 'rgba(240,249,208,0.60)');
  ctx.fillStyle = base;
  ctx.fillRect(-hw, H - hw * 0.72, 2 * hw, hw);
  ctx.restore();

  // The opening is a thin oval, with the front lip brighter than the back.
  const rimW = hw + glass + s;
  ctx.beginPath();
  ctx.ellipse(0, 0, rimW, rimH / 2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(5,20,26,0.42)';
  ctx.fill();
  ctx.strokeStyle = opts.selected ? '#dcfff5' : 'rgba(209,237,221,0.63)';
  ctx.lineWidth = s;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, rimW, rimH / 2, 0, Math.PI * 0.12, Math.PI * 0.91);
  ctx.strokeStyle = 'rgba(255,237,200,0.86)';
  ctx.lineWidth = 1.45 * s;
  ctx.stroke();
}

// The point on the bottle's centre line at world height y.
function axisPoint(pose, y) {
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  const dx = -pose.px;
  const t = pose.py + (y - pose.y - dx * s) / (c || 1e-6);
  return toWorld(pose, 0, t);
}

function drawCork(ctx, geo, t) {
  // t runs 0..1: the cork drops in from above and settles.
  const s = geo.s;
  const ease = 1 - Math.pow(1 - Math.min(1, t), 3);
  const drop = (1 - ease) * -40 * s;
  const w = geo.w * 0.86;
  const h = 15 * s;
  ctx.save();
  ctx.globalAlpha = Math.min(1, t * 3);
  ctx.translate(0, drop);
  roundRect(ctx, -w / 2, -h * 0.55, w, h, 4 * s);
  const grad = ctx.createLinearGradient(0, -h, 0, h);
  grad.addColorStop(0, '#e9c48b');
  grad.addColorStop(1, '#b07d45');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.fillStyle = 'rgba(90,55,20,0.35)';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(i * w * 0.18, -h * 0.05 + (i % 2) * 3 * s, 1.3 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawQuestion(ctx, x, y, s) {
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = `700 ${Math.round(19 * s)}px -apple-system, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', x, y + 1 * s);
}

export function drawSymbol(ctx, kind, x, y, r, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.32;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  switch (kind) {
    case 'circle':
      ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'triangle':
      ctx.moveTo(0, -r * 0.8);
      ctx.lineTo(r * 0.8, r * 0.6);
      ctx.lineTo(-r * 0.8, r * 0.6);
      ctx.closePath();
      ctx.fill();
      break;
    case 'square':
      ctx.rect(-r * 0.62, -r * 0.62, r * 1.24, r * 1.24);
      ctx.fill();
      break;
    case 'diamond':
      ctx.moveTo(0, -r * 0.9);
      ctx.lineTo(r * 0.7, 0);
      ctx.lineTo(0, r * 0.9);
      ctx.lineTo(-r * 0.7, 0);
      ctx.closePath();
      ctx.fill();
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? r * 0.4 : r * 0.9;
        ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      break;
    case 'plus':
      ctx.moveTo(-r * 0.7, 0);
      ctx.lineTo(r * 0.7, 0);
      ctx.moveTo(0, -r * 0.7);
      ctx.lineTo(0, r * 0.7);
      ctx.stroke();
      break;
    case 'cross':
      ctx.moveTo(-r * 0.55, -r * 0.55);
      ctx.lineTo(r * 0.55, r * 0.55);
      ctx.moveTo(r * 0.55, -r * 0.55);
      ctx.lineTo(-r * 0.55, r * 0.55);
      ctx.stroke();
      break;
    case 'ring':
      ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'wave':
      ctx.moveTo(-r * 0.8, 0);
      ctx.bezierCurveTo(-r * 0.4, -r * 0.7, -r * 0.1, -r * 0.7, 0, 0);
      ctx.bezierCurveTo(r * 0.1, r * 0.7, r * 0.4, r * 0.7, r * 0.8, 0);
      ctx.stroke();
      break;
    case 'heart':
      ctx.moveTo(0, r * 0.75);
      ctx.bezierCurveTo(-r * 1.1, 0, -r * 0.6, -r * 0.95, 0, -r * 0.35);
      ctx.bezierCurveTo(r * 0.6, -r * 0.95, r * 1.1, 0, 0, r * 0.75);
      ctx.fill();
      break;
    case 'moon':
      ctx.arc(0, 0, r * 0.75, Math.PI * 0.25, Math.PI * 1.75, false);
      ctx.arc(r * 0.35, 0, r * 0.55, Math.PI * 1.6, Math.PI * 0.4, true);
      ctx.closePath();
      ctx.fill();
      break;
    case 'bars':
      ctx.moveTo(-r * 0.7, -r * 0.35);
      ctx.lineTo(r * 0.7, -r * 0.35);
      ctx.moveTo(-r * 0.7, r * 0.35);
      ctx.lineTo(r * 0.7, r * 0.35);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

// The falling stream of liquid between two bottles.
export function drawStream(ctx, dpr, x, y0, y1, width, color, wobble) {
  if (y1 <= y0) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = PALETTE[color] ? PALETTE[color].fill : HIDDEN_FILL;
  const w0 = width * 1.1;
  const w1 = width * 0.75;
  const wob = Math.sin(wobble) * width * 0.12;
  ctx.beginPath();
  ctx.moveTo(x - w0 / 2, y0);
  ctx.lineTo(x + w0 / 2, y0);
  ctx.quadraticCurveTo(x + w1 / 2 + wob, (y0 + y1) / 2, x + w1 / 2, y1);
  ctx.lineTo(x - w1 / 2, y1);
  ctx.quadraticCurveTo(x - w1 / 2 + wob, (y0 + y1) / 2, x - w0 / 2, y0);
  ctx.fill();
  const shine = ctx.createLinearGradient(x - w0 / 2, 0, x + w0 / 2, 0);
  shine.addColorStop(0, 'rgba(7,24,31,0.26)');
  shine.addColorStop(0.35, 'rgba(255,243,209,0.48)');
  shine.addColorStop(0.78, 'transparent');
  shine.addColorStop(1, 'rgba(7,24,31,0.22)');
  ctx.fillStyle = shine;
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Stone shells
// ---------------------------------------------------------------------------

// Pre-computes the speckles and crack lines for a stone bottle, so that they
// look the same every frame.
export function makeStoneArt(seed) {
  const rng = makeRng(`stone-art:${seed}`);
  const specks = [];
  for (let i = 0; i < 26; i++) specks.push([rng.next(), rng.next(), 0.5 + rng.next(), rng.next() < 0.5]);
  const cracks = [];
  for (let i = 0; i < 7; i++) {
    const pts = [];
    let x = rng.next();
    let y = 0.08 + rng.next() * 0.84;
    const side = rng.next() < 0.5 ? 0 : 1;
    x = side;
    pts.push([x, y]);
    const steps = 3 + rng.int(3);
    for (let k = 0; k < steps; k++) {
      x += (side ? -1 : 1) * (0.12 + rng.next() * 0.16);
      y += (rng.next() - 0.5) * 0.12;
      pts.push([Math.min(1, Math.max(0, x)), y]);
    }
    cracks.push(pts);
  }
  return { specks, cracks };
}

// progress: 0..1 of the way to breaking. remaining: completions still needed.
export function drawStone(ctx, dpr, geo, x, y, art, progress, remaining, shake = 0) {
  const s = geo.s;
  const pad = 5 * s;
  const left = -geo.hw - geo.glass - pad;
  const top = -geo.rimH - pad;
  const w = geo.w + 2 * (geo.glass + pad);
  const h = geo.H + geo.glass + geo.rimH + 2 * pad;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(x + Math.sin(shake * 40) * shake * 5 * s, y);
  roundRect(ctx, left, top, w, h, 14 * s);
  const grad = ctx.createLinearGradient(left, top, left + w, top + h);
  grad.addColorStop(0, 'rgba(150,146,160,0.86)');
  grad.addColorStop(0.5, 'rgba(112,108,124,0.86)');
  grad.addColorStop(1, 'rgba(84,80,96,0.9)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2 * s;
  ctx.strokeStyle = 'rgba(40,36,50,0.55)';
  ctx.stroke();
  ctx.save();
  ctx.clip();
  for (const [sx, sy, sz, light] of art.specks) {
    ctx.fillStyle = light ? 'rgba(255,255,255,0.16)' : 'rgba(30,26,40,0.22)';
    ctx.beginPath();
    ctx.arc(left + sx * w, top + sy * h, sz * 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  const showCracks = Math.round(progress * art.cracks.length);
  ctx.strokeStyle = 'rgba(25,20,35,0.75)';
  ctx.lineWidth = 1.6 * s;
  ctx.lineJoin = 'round';
  for (let i = 0; i < showCracks; i++) {
    ctx.beginPath();
    art.cracks[i].forEach(([cx, cy], k) => {
      const px = left + cx * w;
      const py = top + cy * h;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  ctx.restore();
  // Badge with the number of colours still needed.
  const by = top + h * 0.5;
  ctx.beginPath();
  ctx.arc(0, by, 15 * s, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30,26,44,0.8)';
  ctx.fill();
  ctx.lineWidth = 2 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${Math.round(16 * s)}px -apple-system, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(remaining), 0, by + 1 * s);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Curtains
// ---------------------------------------------------------------------------

// box: {x, y, w, h} in world space. lift: 0 (down) .. 1 (gone).
export function drawCurtain(ctx, dpr, box, remaining, lift, s, shake = 0) {
  if (lift >= 1) return;
  const ease = lift * lift * (3 - 2 * lift);
  const offset = -ease * (box.h + box.y + 40);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1 - Math.max(0, lift - 0.7) / 0.3;
  ctx.translate(Math.sin(shake * 40) * shake * 4 * s, offset);
  const { x, y, w, h } = box;
  // Fabric with folds.
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  const folds = Math.max(4, Math.round(w / (22 * s)));
  for (let i = 0; i <= folds; i++) {
    const t = i / folds;
    grad.addColorStop(t, i % 2 ? '#4a2a6e' : '#6d3f99');
  }
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  // Scalloped bottom edge.
  const scallops = folds;
  for (let i = scallops; i > 0; i--) {
    const x1 = x + (w * i) / scallops;
    const x0 = x + (w * (i - 1)) / scallops;
    ctx.quadraticCurveTo((x0 + x1) / 2, y + h + 10 * s, x0, y + h);
  }
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  // Soft shading at the top.
  const shade = ctx.createLinearGradient(0, y, 0, y + h);
  shade.addColorStop(0, 'rgba(0,0,0,0.25)');
  shade.addColorStop(0.3, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(255,255,255,0.06)');
  ctx.fillStyle = shade;
  ctx.fill();
  // Rod
  roundRect(ctx, x - 8 * s, y - 7 * s, w + 16 * s, 9 * s, 4.5 * s);
  ctx.fillStyle = '#e2b85c';
  ctx.fill();
  // Badge
  const cx = x + w / 2;
  const cy = y + h * 0.45;
  ctx.beginPath();
  ctx.arc(cx, cy, 22 * s, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.lineWidth = 2 * s;
  ctx.strokeStyle = 'rgba(226,184,92,0.9)';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${Math.round(20 * s)}px -apple-system, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(remaining), cx, cy + 1 * s);
  ctx.font = `600 ${Math.round(11 * s)}px -apple-system, system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(remaining === 1 ? 'colour to go' : 'colours to go', cx, cy + 36 * s);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Particles (sparkles, confetti, stone chips)
// ---------------------------------------------------------------------------

export class Particles {
  constructor() {
    this.list = [];
  }
  get active() {
    return this.list.length > 0;
  }
  clear() {
    this.list.length = 0;
  }
  sparkle(x, y, color, s, count = 22) {
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
      const v = (90 + Math.random() * 220) * s;
      this.list.push({
        kind: i % 3 === 0 ? 'star' : 'dot',
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        g: 380 * s,
        life: 0,
        max: 0.6 + Math.random() * 0.5,
        size: (2 + Math.random() * 3) * s,
        color: i % 2 ? '#fff6c8' : color,
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 10,
      });
    }
  }
  chips(x, y, w, h, s) {
    for (let i = 0; i < 34; i++) {
      const px = x + (Math.random() - 0.5) * w;
      const py = y + Math.random() * h;
      const a = Math.atan2(py - (y + h / 2), px - x) + (Math.random() - 0.5);
      const v = (80 + Math.random() * 240) * s;
      this.list.push({
        kind: 'chip',
        x: px,
        y: py,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 120 * s,
        g: 900 * s,
        life: 0,
        max: 0.8 + Math.random() * 0.5,
        size: (3 + Math.random() * 6) * s,
        color: ['#8f8b9c', '#6f6b7d', '#a9a5b6', '#57536a'][i % 4],
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 14,
      });
    }
  }
  confetti(width, height, s, colors) {
    for (let i = 0; i < 140; i++) {
      this.list.push({
        kind: 'confetti',
        x: Math.random() * width,
        y: -20 - Math.random() * height * 0.5,
        vx: (Math.random() - 0.5) * 80 * s,
        vy: (120 + Math.random() * 160) * s,
        g: 60 * s,
        life: 0,
        max: 3 + Math.random() * 1.5,
        size: (5 + Math.random() * 5) * s,
        color: colors[i % colors.length],
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 8,
        sway: Math.random() * 6,
      });
    }
  }
  update(dt) {
    for (const p of this.list) {
      p.life += dt;
      p.vy += p.g * dt;
      if (p.kind === 'confetti') {
        p.vx += Math.sin(p.life * 3 + p.sway) * 40 * dt;
        p.vy = Math.min(p.vy, 260);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.list = this.list.filter((p) => p.life < p.max);
  }
  draw(ctx, dpr) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of this.list) {
      const fade = 1 - Math.max(0, (p.life - p.max * 0.6) / (p.max * 0.4));
      ctx.globalAlpha = Math.max(0, fade);
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.kind === 'dot') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'star') {
        drawSymbol(ctx, 'star', 0, 0, p.size * 1.3, p.color);
      } else if (p.kind === 'chip') {
        ctx.beginPath();
        ctx.moveTo(-p.size / 2, -p.size / 3);
        ctx.lineTo(p.size / 2, -p.size / 2);
        ctx.lineTo(p.size / 3, p.size / 2);
        ctx.lineTo(-p.size / 2, p.size / 3);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}
