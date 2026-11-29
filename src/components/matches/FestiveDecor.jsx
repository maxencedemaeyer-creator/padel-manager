// ─────────────────────────────────────────────────────────────────────────
// Décor festif d'une carte de match (Noël, Nouvel an).
//
// - Entièrement DANS la carte : il ne change jamais sa hauteur ni les couleurs
//   de fond / contour liées à la réponse du joueur.
// - Animation (neige ou confettis + feu d'artifice) dessinée sur un canvas
//   placé DERRIÈRE le texte (z-index négatif, la carte doit être `isolate`).
// - Guirlande SVG de 22 px collée en haut de la carte, au-dessus du contenu.
// - L'animation se met en pause hors écran et reste statique si le téléphone
//   a activé « Réduire les animations ».
// Usage : <Card className="relative isolate …"><FestiveDecor theme="noel" seed={date} /> …</Card>
// ─────────────────────────────────────────────────────────────────────────
import { useEffect, useId, useRef } from "react";

const GARLAND_H = 22;
const FONT = "Manrope, system-ui, sans-serif";

function makeRng(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) h = Math.imul(h ^ seedStr.charCodeAt(i), 16777619);
  let s = (h >>> 0) % 2147483646 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// ── Guirlande de sapin (Noël) ──────────────────────────────────────────────
function bauble(cx, cy, r, grad, R, glitter) {
  let s =
    `<line x1="${cx}" y1="${cy - r - 3.6}" x2="${cx}" y2="${cy - r - 1}" stroke="#b8902a" stroke-width=".7"/>` +
    `<circle cx="${cx}" cy="${cy - r - 4.2}" r="1.2" fill="none" stroke="#d9b23c" stroke-width=".7"/>` +
    `<rect x="${cx - 1.9}" y="${cy - r - 2.4}" width="3.8" height="3" rx=".7" fill="#d9b23c"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${grad}"/>`;
  if (glitter) {
    for (let i = 0; i < 9; i++) {
      const a = R() * 6.283;
      const d = Math.sqrt(R()) * r * 0.85;
      s += `<circle cx="${(cx + d * Math.cos(a)).toFixed(1)}" cy="${(cy + d * Math.sin(a)).toFixed(1)}" r=".35" fill="#fff" opacity="${(0.4 + R() * 0.5).toFixed(2)}"/>`;
    }
  }
  const hx = cx - r * 0.36;
  const hy = cy - r * 0.42;
  return (
    s +
    `<ellipse cx="${hx}" cy="${hy}" rx="${r * 0.3}" ry="${r * 0.16}" fill="#fff" opacity=".65" transform="rotate(-35 ${hx} ${hy})"/>`
  );
}

function noelGarland(w, R, p) {
  const g = (n) => `url(#${p}${n})`;
  const n = Math.max(2, Math.round(w / 150));
  const x0 = 8;
  const seg = (w - 16) / n;
  const D = 4.5;
  const Y0 = 3.5;
  const greens = ["#1f5a2d", "#2b7a3f", "#3a8f4f", "#4aa561", "#256334"];
  let needles = "";
  let branch = "";
  let balls = "";
  let berries = "";
  const junctions = [];
  for (let k = 0; k < n; k++) {
    const xa = x0 + k * seg;
    const xb = xa + seg;
    const pts = [];
    for (let x = xa; x <= xb + 0.1; x += 2) {
      const t = (x - xa) / seg;
      pts.push([x, Y0 + D * 4 * t * (1 - t)]);
    }
    branch += `<path d="M${pts.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(" L")}" fill="none" stroke="#1d4a28" stroke-width="2.6" stroke-linecap="round"/>`;
    for (let i = 1; i < pts.length; i++) {
      const a = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
      for (let side = -1; side <= 1; side += 2) {
        for (let m = 0; m < 2; m++) {
          const ang = a + side * (0.35 + R() * 0.95);
          const len = 3.2 + R() * 3.8;
          const x1 = pts[i][0] + (R() - 0.5) * 2;
          const y1 = pts[i][1];
          needles += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(x1 + len * Math.cos(ang)).toFixed(1)}" y2="${(y1 + len * Math.sin(ang)).toFixed(1)}" stroke="${greens[Math.floor(R() * 5)]}" stroke-width="${(0.8 + R() * 0.5).toFixed(2)}" stroke-linecap="round"/>`;
        }
      }
    }
    for (let i = 0; i < 3; i++) {
      const bt = 0.12 + R() * 0.76;
      const bx = xa + seg * bt;
      const by = Y0 + D * 4 * bt * (1 - bt) + (R() - 0.5) * 3;
      berries += `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="1.5" fill="#d4162c"/><circle cx="${(bx - 0.4).toFixed(1)}" cy="${(by - 0.4).toFixed(1)}" r=".45" fill="#fff" opacity=".7"/>`;
    }
    const pick = k % 2
      ? [["red2", 1], ["red", 0], ["gold", 0]]
      : [["red", 0], ["gold", 0], ["red2", 1]];
    [0.22, 0.5, 0.78].forEach((t, j) => {
      const bx = xa + seg * (t + (R() - 0.5) * 0.06);
      const tt = (bx - xa) / seg;
      const by = Y0 + D * 4 * tt * (1 - tt) + 1;
      const r = (j === 1 ? 3.7 : 3.1) + R() * 0.7;
      balls += bauble(+bx.toFixed(1), by + r * 0.55, r, g(pick[j][0]), R, pick[j][1]);
    });
    junctions.push(xa);
  }
  junctions.push(x0 + n * seg);
  let strings = "";
  let jb = "";
  junctions.forEach((x, idx) => {
    const edge = idx === 0 || idx === junctions.length - 1;
    for (let y = -2; y < Y0 + 1; y += 3) strings += `<circle cx="${x.toFixed(1)}" cy="${y}" r="1" fill="#c8102e"/>`;
    if (!edge) jb += bauble(x, Y0 + 2.6, 3.2, g(idx % 2 ? "red" : "gold"), R, idx % 2 === 0);
  });
  return (
    `<defs>` +
    `<radialGradient id="${p}red" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ff9a9a"/><stop offset=".45" stop-color="#d4162c"/><stop offset="1" stop-color="#7d0817"/></radialGradient>` +
    `<radialGradient id="${p}red2" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ff7070"/><stop offset=".5" stop-color="#b30d28"/><stop offset="1" stop-color="#5e0512"/></radialGradient>` +
    `<radialGradient id="${p}gold" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#e8b931"/><stop offset="1" stop-color="#8f6510"/></radialGradient>` +
    `<filter id="${p}ds" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation=".9" flood-color="#0b1a10" flood-opacity=".4"/></filter>` +
    `</defs>` +
    `<g filter="url(#${p}ds)">${strings}${branch}${needles}${berries}</g><g filter="url(#${p}ds)">${balls}${jb}</g>`
  );
}

// ── Guirlande « HAPPY NEW YEAR » en fanions colorés (Nouvel an) ────────────
function starPoly(cx, cy, R, fill) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? R * 0.45 : R;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(" ")}" fill="${fill}" stroke="#9a6f10" stroke-width=".4"/>`;
}

const HNY = "HAPPY NEW YEAR";
const BUNTING_COLORS = [
  ["#f2c94c", "#0f1b3d"],
  ["#ff3d7f", "#ffffff"],
  ["#2db4ff", "#ffffff"],
  ["#7c5cff", "#ffffff"],
  ["#2fd47a", "#0f1b3d"],
];

function newYearBunting(w, _R, p) {
  const n = HNY.length;
  const sw = Math.max(15, Math.min(24, (w - 16) / n));
  const x0 = (w - sw * n) / 2;
  const Y0 = 2.5;
  const D = 3;
  const Y = (x) => {
    const t = x / w;
    return Y0 + D * 4 * t * (1 - t);
  };
  let wire = `M2 ${Y(2).toFixed(1)}`;
  for (let x = 6; x <= w - 2; x += 4) wire += ` L${x} ${Y(x).toFixed(1)}`;
  let s = `<defs><filter id="${p}ds" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation=".9" flood-color="#0b1a10" flood-opacity=".4"/></filter></defs>`;
  s += `<path d="${wire}" fill="none" stroke="#56627a" stroke-width=".9"/>`;
  let ci = 0;
  for (let i = 0; i < n; i++) {
    const ch = HNY.charAt(i);
    const cx = x0 + sw * (i + 0.5);
    const y = Y(cx);
    const slope = Math.atan((D * 4 * (1 - (2 * cx) / w)) / w) * 57.3;
    if (ch === " ") {
      s += starPoly(cx, y + 6, 3.8, "#f2c94c");
      continue;
    }
    const pw = sw - 2.6;
    const h = 12;
    const c = BUNTING_COLORS[ci++ % BUNTING_COLORS.length];
    s +=
      `<g transform="rotate(${slope.toFixed(1)} ${cx.toFixed(1)} ${y.toFixed(1)})" filter="url(#${p}ds)">` +
      `<polygon points="${(cx - pw / 2).toFixed(1)},${(y + 0.5).toFixed(1)} ${(cx + pw / 2).toFixed(1)},${(y + 0.5).toFixed(1)} ${(cx + pw / 2).toFixed(1)},${(y + h).toFixed(1)} ${cx.toFixed(1)},${(y + h - 3.4).toFixed(1)} ${(cx - pw / 2).toFixed(1)},${(y + h).toFixed(1)}" fill="${c[0]}"/>` +
      `<text x="${cx.toFixed(1)}" y="${(y + 7.6).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="7.4" fill="${c[1]}">${ch}</text></g>`;
  }
  return s;
}

const GARLANDS = { noel: noelGarland, nouvelan: newYearBunting };

// ── Animation canvas : neige (Noël) ou confettis + feu d'artifice (Nouvel an) ──
const PARTY_COLORS = ["#ffc21a", "#ff3d7f", "#2db4ff", "#7c5cff", "#2fd47a", "#ff8a1f"];

function startFx(canvas, kind) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 0;
  let h = 0;
  let items = [];
  let bursts = [];
  let rockets = [];
  let raf = 0;
  let visible = true;
  let last = 0;
  let clock = 0;
  let nextShow = 1.2;

  const mk = () => {
    if (kind === "snow") {
      return {
        x: Math.random() * w, y: Math.random() * h, r: 1.5 + Math.random() * 2,
        vy: 12 + Math.random() * 24, ph: Math.random() * 6.28, amp: 6 + Math.random() * 10,
        sp: 0.4 + Math.random() * 0.8, glyph: Math.random() < 0.25, a: 0.85 + Math.random() * 0.15,
      };
    }
    const r = Math.random();
    const ang = Math.random() * 6.283;
    const sp = 10 + Math.random() * 26;
    return {
      x: Math.random() * w, y: Math.random() * h, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 7, ph: Math.random() * 6.28,
      s: 3 + Math.random() * 3.2, c: PARTY_COLORS[Math.floor(Math.random() * PARTY_COLORS.length)],
      shape: r < 0.5 ? 0 : r < 0.8 ? 1 : 2, a: 0.9,
    };
  };

  const draw = (t) => {
    ctx.clearRect(0, 0, w, h);
    for (const f of items) {
      ctx.globalAlpha = f.a;
      if (kind === "snow") {
        const x = f.x + Math.sin(t * f.sp + f.ph) * f.amp;
        if (f.glyph) {
          ctx.fillStyle = "#5f9bd0";
          ctx.font = `${f.r * 5.6}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("❄", x, f.y);
        } else {
          ctx.beginPath();
          ctx.arc(x, f.y, f.r, 0, 6.283);
          ctx.fillStyle = "#fff";
          ctx.fill();
          ctx.lineWidth = 0.9;
          ctx.strokeStyle = "rgba(70,125,190,.85)";
          ctx.stroke();
        }
      } else {
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.fillStyle = f.c;
        ctx.strokeStyle = f.c;
        if (f.shape === 0) {
          ctx.scale(1, Math.cos(t * 3 + f.ph));
          ctx.fillRect(-f.s, -f.s * 0.55, f.s * 2, f.s * 1.1);
        } else if (f.shape === 1) {
          ctx.beginPath();
          ctx.arc(0, 0, f.s * 0.5, 0, 6.283);
          ctx.fill();
        } else {
          const wv = f.s * 0.9 * Math.sin(t * 4 + f.ph);
          ctx.lineWidth = 1.4;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-f.s * 1.6, 0);
          ctx.quadraticCurveTo(-f.s * 0.8, -wv, 0, 0);
          ctx.quadraticCurveTo(f.s * 0.8, wv, f.s * 1.6, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    if (kind === "party") {
      for (const r of rockets) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = r.c;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x, r.y + 9);
        ctx.stroke();
      }
      for (const q of bursts) {
        const k = 1 - q.life / q.max;
        ctx.fillStyle = q.c;
        ctx.globalAlpha = Math.max(0, k);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 1 + 1.3 * k, 0, 6.283);
        ctx.fill();
        ctx.globalAlpha = Math.max(0, k * 0.35);
        ctx.beginPath();
        ctx.arc(q.x - q.vx * 0.04, q.y - q.vy * 0.04, 1.2 * k, 0, 6.283);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };

  const resize = () => {
    const rc = canvas.getBoundingClientRect();
    w = rc.width;
    h = rc.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n =
      kind === "snow"
        ? Math.max(18, Math.min(54, Math.round((w * h) / 2600)))
        : Math.max(20, Math.min(46, Math.round((w * h) / 3300)));
    items = Array.from({ length: n }, mk);
    draw(0);
  };

  const frame = (ts) => {
    raf = 0;
    if (!visible || reduce) return;
    const dt = Math.min(0.05, (ts - last) / 1000 || 0);
    last = ts;
    clock += dt;
    for (const f of items) {
      if (kind === "snow") {
        f.y += f.vy * dt;
        if (f.y > h + 6) { f.y = -6; f.x = Math.random() * w; }
      } else {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.rot += f.vr * dt;
        if (f.x < -8) f.x = w + 8; else if (f.x > w + 8) f.x = -8;
        if (f.y < -8) f.y = h + 8; else if (f.y > h + 8) f.y = -8;
      }
    }
    if (kind === "party") {
      if (clock > nextShow) {
        rockets.push({
          x: w * (0.15 + Math.random() * 0.7), y: h + 4, ty: h * (0.25 + Math.random() * 0.3), vy: -140,
          c: PARTY_COLORS[Math.floor(Math.random() * PARTY_COLORS.length)],
        });
        nextShow = clock + 3.5 + Math.random() * 3.5;
      }
      rockets = rockets.filter((r) => {
        r.y += r.vy * dt;
        if (r.y <= r.ty) {
          const cols = [r.c, "#ffd54a", "#ffffff"];
          for (let i = 0; i < 26; i++) {
            const a = (i / 26) * 6.283 + Math.random() * 0.2;
            const sp = 34 + Math.random() * 34;
            bursts.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.9 + Math.random() * 0.5, c: cols[i % 3] });
          }
          return false;
        }
        return true;
      });
      bursts = bursts.filter((q) => {
        q.life += dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.vy += 40 * dt;
        q.vx *= 0.985;
        return q.life < q.max;
      });
    }
    draw(clock);
    raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (!raf && visible && !reduce) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };

  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) start(); })
    : null;
  io?.observe(canvas);
  const ro = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => { resize(); start(); })
    : null;
  if (ro) ro.observe(canvas); else { resize(); start(); }

  return () => {
    if (raf) cancelAnimationFrame(raf);
    io?.disconnect();
    ro?.disconnect();
  };
}

export default function FestiveDecor({ theme, seed = "" }) {
  const canvasRef = useRef(null);
  const svgRef = useRef(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const garland = GARLANDS[theme];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    return startFx(canvas, theme === "noel" ? "snow" : "party");
  }, [theme]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !garland) return undefined;
    const paint = () => {
      const w = Math.round(svg.getBoundingClientRect().width) || 320;
      svg.setAttribute("viewBox", `0 0 ${w} ${GARLAND_H}`);
      svg.innerHTML = garland(w, makeRng(`${theme}${seed}`), `fx${uid}`);
    };
    paint();
    if (typeof ResizeObserver !== "function") return undefined;
    let timer;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(paint, 60);
    });
    ro.observe(svg);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [theme, seed, garland, uid]);

  if (!garland) return null;
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 -z-10 rounded-[26px] overflow-hidden pointer-events-none">
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 z-[2] rounded-t-[26px] overflow-hidden pointer-events-none"
        style={{ height: GARLAND_H }}
      >
        <svg ref={svgRef} className="block w-full" height={GARLAND_H} preserveAspectRatio="xMidYMin meet" />
      </div>
    </>
  );
}
