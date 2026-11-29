// ─────────────────────────────────────────────────────────────────────────
// Bloc "Top 3 du club" (anciennement "Classement du club", renommé le
// 21/09/2026 : le mot "Classement" est réservé au classement officiel P100,
// P200…) — par % de victoires. Visible par tous, en tête de l'onglet Équipe.
// Présentation en podium (top 3) ; un bouton "à déplier"
// affiche les places 4 à 10.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { computePlayerStats } from "../../lib/stats";
import { getFirstName } from "../../lib/utils";
import { PlayerAvatar } from "./PlayerAvatar";

const PODIUM_STYLE = {
  1: { medal: "🥇", height: "h-16", bar: "bg-amber-300/60 border-amber-400", avatar: 36 },
  2: { medal: "🥈", height: "h-10", bar: "bg-slate-300/60 border-slate-400", avatar: 32 },
  3: { medal: "🥉", height: "h-8", bar: "bg-orange-300/60 border-orange-400", avatar: 32 },
};

function record(stats) {
  return `${stats.wins}V${stats.draws > 0 ? `-${stats.draws}N` : ""}-${stats.losses}D`;
}

function PodiumSlot({ rank, entry }) {
  const s = PODIUM_STYLE[rank];
  return (
    <div className="flex-1 min-w-0 flex flex-col items-center">
      <PlayerAvatar player={entry.player} size={s.avatar} />
      <span className="mt-1 w-full text-center text-sm font-semibold truncate">
        {getFirstName(entry.player.name)}
      </span>
      <span className="pm-mono text-xs font-bold text-[var(--color-text)]">{entry.stats.winRate}%</span>
      <span className="text-[10px] text-[var(--color-text-dim)] mb-1">{record(entry.stats)}</span>
      <div
        className={`w-full rounded-t-lg border-t border-x flex items-start justify-center pt-1 ${s.height} ${s.bar}`}
      >
        <span className="text-lg leading-none">{s.medal}</span>
      </div>
    </div>
  );
}

export function ClubRankingBanner({ players, matches }) {
  const [expanded, setExpanded] = useState(false);

  const ranked = players
    // Les joueurs occasionnels gardent toutes leurs statistiques (visibles
    // sur leur propre fiche), mais restent hors de ce classement par défaut
    // — même logique que sur la liste "Équipe" (voir PlayersView.jsx), pour
    // ne pas polluer un classement censé refléter le noyau régulier du club.
    .filter((p) => !p.isOccasional)
    .map((p) => ({ player: p, stats: computePlayerStats(p.id, matches) }))
    // Un match nul compte désormais comme un match "décidé" (voir
    // lib/stats.js) : un joueur qui n'a que des matchs nuls doit donc
    // apparaître ici aussi, pas seulement ceux qui ont gagné/perdu.
    .filter((r) => r.stats.wins + r.stats.losses + r.stats.draws > 0)
    .sort((a, b) => b.stats.winRate - a.stats.winRate || b.stats.wins - a.stats.wins)
    .slice(0, 10);

  if (ranked.length === 0) return null;

  const podium = ranked.slice(0, 3);
  // Ordre d'affichage du podium : 2e, 1er, 3e (le 1er au centre).
  const podiumOrder = [podium[1], podium[0], podium[2]]
    .map((entry) => (entry ? { entry, rank: podium.indexOf(entry) + 1 } : null))
    .filter(Boolean);
  const rest = expanded ? ranked.slice(3, 10) : [];
  const canExpand = ranked.length > 3;

  return (
    <div className="rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text)] shadow-sm p-4 mb-5">
      <p className="text-sm font-semibold text-[var(--color-text)] mb-3">
        🏆 Top 3 du club <span className="font-normal text-[var(--color-text-dim)]">(% de victoires)</span>
      </p>

      <div className="flex items-end gap-2">
        {podiumOrder.map(({ entry, rank }) => (
          <PodiumSlot key={entry.player.id} rank={rank} entry={entry} />
        ))}
      </div>

      {rest.length > 0 && (
        <div className="flex flex-col gap-1.5 mt-3">
          {rest.map((r, idx) => (
            <div
              key={r.player.id}
              className="flex items-center gap-3 bg-[var(--color-surface-2)] rounded-xl px-3 py-1.5"
            >
              <span className="w-4 text-center text-sm font-bold text-[var(--color-text-faint)] shrink-0">
                {idx + 4}
              </span>
              <PlayerAvatar player={r.player} size={28} />
              <span className="flex-1 min-w-0 text-sm font-semibold truncate">
                {getFirstName(r.player.name)}
              </span>
              <span className="text-xs text-[var(--color-text-dim)] shrink-0">{record(r.stats)}</span>
              <span className="pm-mono font-bold text-sm shrink-0 w-11 text-right">
                {r.stats.winRate}%
              </span>
            </div>
          ))}
        </div>
      )}

      {canExpand && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-3 w-full text-xs font-semibold text-sky-700 hover:text-sky-900 py-1.5 rounded-full bg-[var(--color-surface-2)] hover:bg-sky-100 active:scale-[0.98] transition-all"
        >
          {expanded ? "Replier ▲" : "Voir le top 10 ▼"}
        </button>
      )}
    </div>
  );
}
