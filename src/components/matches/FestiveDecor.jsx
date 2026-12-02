// ─────────────────────────────────────────────────────────────────────────
// Décor festif d'une carte de match (Noël, Nouvel an) : uniquement l'animation
// à l'intérieur de la carte, neige (Noël) ou confettis + petit feu d'artifice
// (Nouvel an). Les émojis à côté de l'heure sont ajoutés par les cartes
// (voir FESTIVE_EMOJIS dans lib/festiveThemes.js).
//
// - Dessinée sur un canvas placé DERRIÈRE le texte (z-index négatif : la carte
//   doit être `relative isolate`). Ne change ni la taille de la carte ni les
//   couleurs de fond / contour liées à la réponse du joueur.
// - Se met en pause hors écran et reste statique si le téléphone a activé
//   « Réduire les animations ».
// Usage : <Card className="relative isolate …"><FestiveDecor theme="noel" /> …</Card>
// ─────────────────────────────────────────────────────────────────────────
import { useEffect, useRef } from "react";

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
  const known = theme === "noel" || theme === "nouvelan";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !known) return undefined;
    return startFx(canvas, theme === "noel" ? "snow" : "party");
  }, [theme, known]);

  if (!known) return null;
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10 rounded-[26px] overflow-hidden pointer-events-none">
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
}
