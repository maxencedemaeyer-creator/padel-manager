// ─────────────────────────────────────────────────────────────────────────
// Décor festif d'une carte de match (Noël, Nouvel an).
//
// - Entièrement DANS la carte : il ne change jamais sa hauteur ni les couleurs
//   de fond / contour liées à la réponse du joueur.
// - Cadre intérieur SVG (contour rayé rouge et blanc + houx pour Noël, double
//   filet or + étincelles pour le Nouvel an), posé au-dessus du fond mais sans
//   toucher au contour de réponse de la carte.
// - Animation (neige ou confettis + feu d'artifice) dessinée sur un canvas
//   placé DERRIÈRE le texte (z-index négatif, la carte doit être `isolate`).
// - L'animation se met en pause hors écran et reste statique si le téléphone
//   a activé « Réduire les animations ».
// Usage : <Card className="relative isolate …"><FestiveDecor theme="noel" /> …</Card>
// ─────────────────────────────────────────────────────────────────────────
import { useEffect, useId, useRef } from "react";

// Rayon des coins de la carte (Card : rounded-[26px]).
const R = 26;

// ── Briques de dessin des cadres ───────────────────────────────────────────
const ring = (w, h, i, sw, stroke) =>
  `<rect x="${i + sw / 2}" y="${i + sw / 2}" width="${w - 2 * i - sw}" height="${h - 2 * i - sw}" rx="${Math.max(2, R - i - sw / 2)}" fill="none" stroke="${stroke}" stroke-width="${sw}"/>`;

const hair = (w, h, i, color, op) =>
  `<rect x="${i}" y="${i}" width="${w - 2 * i}" height="${h - 2 * i}" rx="${R - i}" fill="none" stroke="${color}" stroke-width=".9" opacity="${op}"/>`;

const sparkle = (x, y, sz, fill) =>
  `<path transform="translate(${x} ${y}) scale(${sz})" d="M0 -6 Q0.6 -0.6 6 0 Q0.6 0.6 0 6 Q-0.6 0.6 -6 0 Q-0.6 -0.6 0 -6Z" fill="${fill}" stroke="#9a6f10" stroke-width=".5"/>`;

// Petit houx (2 feuilles + 3 baies) centré sur le bord haut.
function sprig(cx, y) {
  const leaf = "M0 0 C4 -4 10 -3.5 12 0.5 C8 3.5 3 3.5 0 0Z";
  return (
    `<g transform="translate(${cx} ${y})">` +
    `<g fill="#2b7a3f" stroke="#1d4a28" stroke-width=".5"><path d="${leaf}" transform="rotate(12)"/><path d="${leaf}" transform="scale(-1 1) rotate(12)"/></g>` +
    `<circle cx="-2.4" cy="1.2" r="2.1" fill="#d4162c"/><circle cx="2.4" cy="1.2" r="2.1" fill="#d4162c"/><circle cx="0" cy="3.4" r="2.1" fill="#b30d28"/>` +
    `<circle cx="-3" cy=".5" r=".6" fill="#fff" opacity=".8"/><circle cx="1.8" cy=".5" r=".6" fill="#fff" opacity=".8"/><circle cx="-.6" cy="2.7" r=".6" fill="#fff" opacity=".8"/>` +
    `</g>`
  );
}

// Noël : contour rayé rouge / blanc (sucre d'orge) + houx en haut au centre.
function noelFrame(w, h, u) {
  return (
    `<defs><pattern id="${u}" width="14" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<rect x="0" y="0" width="7" height="20" fill="#d7263d"/><rect x="7" y="0" width="7" height="20" fill="#ffffff"/></pattern></defs>` +
    ring(w, h, 3, 5, `url(#${u})`) +
    hair(w, h, 3, "#b30d28", 0.8) +
    hair(w, h, 8, "#b30d28", 0.8) +
    sprig(w / 2, 4.5)
  );
}

// Nouvel an : double filet or + étincelles dans les coins.
function nouvelanFrame(w, h, u) {
  return (
    `<defs><linearGradient id="${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8b931"/><stop offset=".3" stop-color="#fff1a8"/><stop offset=".6" stop-color="#e8b931"/><stop offset="1" stop-color="#b8891a"/></linearGradient></defs>` +
    ring(w, h, 3, 3.2, `url(#${u})`) +
    hair(w, h, 9, "#e8b931", 0.8) +
    sparkle(13, 13, 1.05, "#f2c94c") +
    sparkle(w - 13, 13, 1.05, "#f2c94c") +
    sparkle(13, h - 13, 1.05, "#f2c94c") +
    sparkle(w - 13, h - 13, 1.05, "#f2c94c")
  );
}

const FRAMES = { noel: noelFrame, nouvelan: nouvelanFrame };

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

export default function FestiveDecor({ theme }) {
  const canvasRef = useRef(null);
  const svgRef = useRef(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const frame = FRAMES[theme];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !frame) return undefined;
    return startFx(canvas, theme === "noel" ? "snow" : "party");
  }, [theme, frame]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !frame) return undefined;
    const paint = () => {
      const r = svg.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      if (!w || !h) return;
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.innerHTML = frame(w, h, `fx${uid}`);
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
  }, [theme, frame, uid]);

  if (!frame) return null;
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 -z-10 rounded-[26px] overflow-hidden pointer-events-none">
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>
      <svg
        ref={svgRef}
        aria-hidden="true"
        className="absolute inset-0 z-[2] w-full h-full rounded-[26px] pointer-events-none"
      />
    </>
  );
}
