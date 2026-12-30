// ─────────────────────────────────────────────────────────────────────────
// Modale "Ajouter un score" : grille de sets par équipe, vainqueur déduit
// automatiquement, ou "Pas de score" (un seul bouton depuis le 25/09/2026 : les
// anciens boutons « match amical » et « équipes changées » sont fusionnés — si
// les équipes ont changé, on ajoute une manche, voir RoundModal.jsx).
//
// Depuis le 18/09/2026 (voir claude/feature-ranking-padel-manager.md) : toute
// écriture d'un score exploitable (premier encodage OU correction d'un score
// déjà traité) met aussi à jour le Ranking des 4 joueurs concernés, via le
// moteur partagé src/lib/levelRating.js — voir applyMatchAndRanking() plus
// bas, dupliquée à l'identique dans PostMatchModal.jsx (même principe que le
// reste de la logique de saisie de score, déjà dupliquée entre ces deux
// fichiers avant ce projet).
// ─────────────────────────────────────────────────────────────────────────
import React, { useState } from "react";
import { doc, writeBatch, deleteField } from "firebase/firestore";
import { db } from "../../firebase";
import { cn } from "../../lib/utils";
import { computeWinnerFromSets, hasMatchScore } from "../../lib/matchLogic";
import { computeRankingUpdateForMatch, cancelRankingForMatch, UNRANK_PLAYER } from "../../lib/levelRating";
import { addSessionResyncToBatch } from "../../lib/sessionResync";
import { reviewUpdateFor } from "../../lib/scoreReview";
import { useAppData } from "../../context/AppContext";
import { logActivity, matchLabel, scoreLabel } from "../../lib/activityLog";
import { canEditExistingScore } from "../../lib/permissions";
import { Modal, Button } from "../ui";

// Applique en une seule écriture atomique (writeBatch) le score du match ET,
// s'il y a un score exploitable (ou s'il y en avait un avant cette
// correction, ou si c'est un match « Pas de score » qui rapporte le bonus
// d'assiduité seul — v3), la mise à jour du Ranking des 4 joueurs — voir
// src/lib/levelRating.js (§4.1-§4.9 de la spec). Le Ranking reste
// "best-effort" : si les 4 participants ne forment pas exactement 2 équipes
// de 2 joueurs identifiables (cas qui ne devrait jamais arriver en usage
// réel, voir §5 de la spec), `computeRankingUpdateForMatch` renvoie `null`
// et seul le score est enregistré, sans bloquer l'enregistrement.
async function applyMatchAndRanking({ match, players, matches, sets, matchType, winningTeam, teamsUnreliable, by }) {
  const batch = writeBatch(db);
  const matchUpdate = { scores: sets, matchType, winningTeam, teamsUnreliable };

  const teamAIds = (match.participants || [])
    .filter((p) => p.team === "A")
    .map((p) => p.playerId);
  const teamBIds = (match.participants || [])
    .filter((p) => p.team === "B")
    .map((p) => p.playerId);
  const playersById = Object.fromEntries(players.map((p) => [p.id, p]));
  const previousLevelDeltas = match.levelDeltas || null;
  const hasScore = hasMatchScore({ scores: sets });
  // v3 (21/09/2026) : « Pas de score » (matchType "Amical") = le match a bien
  // été joué → chaque joueur qui a un niveau reçoit le bonus d'assiduité seul.
  const bonusOnly = !hasScore && matchType === "Amical";

  let rankingResult = null;
  if (hasScore || bonusOnly) {
    rankingResult = computeRankingUpdateForMatch({
      teamAIds,
      teamBIds,
      playersById,
      sets,
      winningTeam,
      previousLevelDeltas,
      matches,
      match,
      bonusOnly,
    });
    if (rankingResult) {
      // Aucun joueur classé dans un match sans score : rien à mémoriser.
      matchUpdate.levelDeltas =
        Object.keys(rankingResult.levelDeltas).length > 0
          ? rankingResult.levelDeltas
          : deleteField();
    }
  }
  if (!hasScore && !rankingResult && previousLevelDeltas) {
    // Le score exploitable a disparu (correction) : on annule l'ancien
    // ajustement sans en appliquer de nouveau — voir §4.8.B de la spec.
    rankingResult = cancelRankingForMatch({ previousLevelDeltas, playersById });
    matchUpdate.levelDeltas = deleteField();
  }

  // Confirmation par les autres joueurs (voir lib/scoreReview.js).
  Object.assign(
    matchUpdate,
    reviewUpdateFor({
      match,
      key: "main",
      by,
      before: match,
      after: { participants: match.participants, scores: sets },
    })
  );
  batch.update(doc(db, "matches", match.id), matchUpdate);

  if (rankingResult) {
    Object.entries(rankingResult.playerUpdates).forEach(([playerId, update]) => {
      const playerRef = doc(db, "players", playerId);
      if (update === UNRANK_PLAYER) {
        batch.update(playerRef, {
          internalScore: deleteField(),
          internalScoreReliability: deleteField(),
        });
      } else {
        batch.update(playerRef, update);
      }
    });
  }

  // Remise en ordre de la soirée : si une manche POSTÉRIEURE a déjà son niveau
  // calculé (saisie dans le désordre), on rejoue la soirée dans l'ordre (0
  // écriture en plus dans le cas normal) — voir src/lib/sessionResync.js.
  addSessionResyncToBatch({
    batch,
    matches,
    players,
    matchId: match.id,
    roundIndex: 0,
    matchPatch: {
      scores: sets,
      matchType,
      winningTeam,
      teamsUnreliable,
      levelDeltas:
        rankingResult && rankingResult.levelDeltas && Object.keys(rankingResult.levelDeltas).length > 0
          ? rankingResult.levelDeltas
          : null,
    },
    rankingResult,
  });

  await batch.commit();
  // Journal d'activité (étape 4 des rôles) — jamais bloquant.
  const before = hasMatchScore(match) ? scoreLabel(match.scores) : match.matchType === "Amical" ? "« Pas de score »" : null;
  const after = matchType === "Amical" ? "« Pas de score »" : `score ${scoreLabel(sets)}`;
  logActivity("score", `${before ? "Score modifié" : "Score encodé"} : ${after} — ${matchLabel(match)}${before ? ` (avant : ${before})` : ""}`);
}

export function EndMatchModal({ match, onClose }) {
  const { players, matches, perms, connectedPlayer } = useAppData();
  // Un joueur (non-admin) ne peut qu'ENCODER un score quand il n'y en a pas
  // encore ; dès qu'un score existe, seul l'admin peut le modifier.
  const playerBlocked = !canEditExistingScore(perms, match) && hasMatchScore(match);

  const initSet = (set) => {
    if (set && typeof set === "object") return { a: set.a ?? "", b: set.b ?? "" };
    if (typeof set === "string" && set.includes("-")) {
      const [a, b] = set.split("-");
      return { a: (a || "").trim(), b: (b || "").trim() };
    }
    return { a: "", b: "" };
  };
  const [sets, setSets] = useState(() => ({
    set1: initSet(match.scores?.set1),
    set2: initSet(match.scores?.set2),
    set3: initSet(match.scores?.set3),
  }));
  const [saving, setSaving] = useState(false);

  const teamAParticipants = (match.participants || []).filter((p) => p.team === "A");
  const teamBParticipants = (match.participants || []).filter((p) => p.team === "B");
  const teamLabel = (list, fallback) =>
    list.length
      ? list
          .map((p) => players.find((pl) => pl.id === p.playerId)?.name || p.name)
          .join(" & ")
      : fallback;

  const updateSet = (key, side, value) => {
    const digits = value.replace(/\D/g, "").slice(0, 2);
    setSets((prev) => ({ ...prev, [key]: { ...prev[key], [side]: digits } }));
  };
  const isSuspicious = (v) => v !== "" && Number(v) > 7;
  const anySuspicious = ["set1", "set2", "set3"].some(
    (k) => isSuspicious(sets[k].a) || isSuspicious(sets[k].b)
  );
  // Avertissement discret (voir §5 de la spec) : si rien d'exploitable n'est
  // saisi, le score s'enregistre normalement mais le niveau ne bouge pas. Le
  // message oriente vers « Pas de score » si le match a bien été joué (v3 :
  // ce bouton rapporte le bonus d'assiduité).
  const noExploitableData = !hasMatchScore({ scores: sets });

  // Un score saisi ici correspond toujours à un match officiel — le bouton
  // "Pas de score" ci-dessous couvre l'autre cas.
  const submit = async () => {
    if (playerBlocked) return;
    setSaving(true);
    try {
      await applyMatchAndRanking({
        by: connectedPlayer?.id,
        match,
        players,
        matches,
        sets,
        matchType: "Officiel",
        winningTeam: computeWinnerFromSets(sets),
        teamsUnreliable: false,
      });
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // "Pas de score" enregistre et referme immédiatement, sans passer par le
  // bouton principal. Le match reste "fiable" (teamsUnreliable false) : la
  // composition de base a bien été jouée au début ; les changements d'équipes
  // se saisissent via « Ajouter une manche ».
  const noScore = async () => {
    setSaving(true);
    try {
      await applyMatchAndRanking({
        by: connectedPlayer?.id,
        match,
        players,
        matches,
        sets: { set1: null, set2: null, set3: null },
        matchType: "Amical",
        winningTeam: null,
        teamsUnreliable: false,
      });
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  const rows = [
    { side: "a", label: teamLabel(teamAParticipants, "Équipe A"), tone: true },
    { side: "b", label: teamLabel(teamBParticipants, "Équipe B"), tone: false },
  ];

  return (
    <Modal
      title="Ajouter un score"
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={saving || playerBlocked}>
            {saving ? "Enregistrement..." : "Enregistrer"}
          </Button>
        </>
      }
    >
      <p className="text-xs text-[var(--color-text-dim)] mb-4">
        Le vainqueur est déterminé automatiquement à partir des sets encodés
        ci-dessous.
      </p>

      <div className="grid grid-cols-[1fr_48px_48px_48px] gap-2 items-center mb-2">
        <span />
        {["Set 1", "Set 2", "Set 3"].map((label) => (
          <span
            key={label}
            className="text-center text-[11px] font-bold uppercase tracking-wide text-[var(--color-text-faint)]"
          >
            {label}
          </span>
        ))}
      </div>

      {rows.map((row, i) => (
        <React.Fragment key={row.side}>
          <div className="grid grid-cols-[1fr_48px_48px_48px] gap-2 items-center mb-2">
            <span className="flex items-center gap-1.5 text-sm font-semibold truncate pr-2">
              <span
                className={cn(
                  "w-2.5 h-2.5 rounded-full shrink-0",
                  row.tone ? "bg-emerald-400" : "bg-sky-400"
                )}
              />
              {row.label}
            </span>
            {["set1", "set2", "set3"].map((k) => (
              <input
                key={k}
                type="text"
                inputMode="numeric"
                value={sets[k][row.side]}
                onChange={(e) => updateSet(k, row.side, e.target.value)}
                className={cn(
                  "w-12 h-12 rounded-xl border text-center text-lg font-bold pm-mono focus:outline-none focus:ring-2 focus:ring-sky-100 focus:border-sky-300",
                  row.tone
                    ? "border-emerald-200 bg-emerald-50"
                    : "border-sky-200 bg-sky-50"
                )}
              />
            ))}
          </div>
          {i === 0 && <div className="h-px bg-[var(--color-border)] mb-2" />}
        </React.Fragment>
      ))}
      {anySuspicious && (
        <p className="text-[var(--color-danger)] text-[11px] font-semibold mb-2">
          ⚠️ Un score de set dépasse généralement 7 jeux — vérifiez la saisie.
        </p>
      )}
      {noExploitableData && (
        <p className="text-[var(--color-text-faint)] text-[11px] mb-2">
          Aucun score exploitable saisi pour l'instant — le niveau ne sera pas mis à jour. Si le
          match a bien été joué sans score, utilisez le bouton « Pas de score » ci-dessous.
        </p>
      )}

      {playerBlocked && (
        <p className="text-[var(--color-danger)] text-[11px] font-semibold mb-2">
          Un score vient d'être encodé pour ce match — fermez cette fenêtre.
        </p>
      )}

      <div className="flex flex-col gap-2 mt-3">
        {perms.markNoScore && (
          <Button
            variant="secondary"
            className="w-full !text-xs"
            onClick={noScore}
            disabled={saving}
          >
            Pas de score
          </Button>
        )}
        <p className="text-[var(--color-text-faint)] text-[11px] text-center">
          Un match joué sans score rapporte quand même un petit bonus de régularité à chaque
          joueur qui a un niveau. Si les équipes ont changé en cours de route, vous pourrez
          ajouter une manche ensuite depuis le bloc « Dernier résultat ».
        </p>
        {!canEditExistingScore(perms, match) && (
          <p className="text-[var(--color-text-faint)] text-[10px] text-center">
            Pour modifier un score, contactez le coach ou l'administrateur.
          </p>
        )}
      </div>
    </Modal>
  );
}
