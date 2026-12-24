// ─────────────────────────────────────────────────────────────────────────
// Modale admin "assigner / remplacer un joueur" sur une place de terrain,
// avec détection des conflits (déjà engagé ce jour-là ailleurs, ou ayant
// répondu absent à cette session).
// ─────────────────────────────────────────────────────────────────────────
import { useState, useMemo } from "react";
import { doc, updateDoc, writeBatch, deleteField } from "firebase/firestore";
import { db } from "../../firebase";
import { cn, formatDateFR } from "../../lib/utils";
import { useAppData } from "../../context/AppContext";
import { logActivity, matchLabel } from "../../lib/activityLog";
import {
  hasMatchScore,
  getCourtSlots,
  getMatchTiming,
  groupMatchesBySession,
} from "../../lib/matchLogic";
import { COURT_SLOT_DEFS } from "../../lib/constants";
import { getRounds } from "../../lib/rounds";
import { addSessionResyncToBatch } from "../../lib/sessionResync";
import {
  computeCourtSwap,
  courtsHaveDifferentAccounting,
  getOtherSessionCourts,
} from "../../lib/courtSwap";
import { PlayerSlotCard } from "./PlayerSlotCard";
import {
  computeRankingUpdateForMatch,
  cancelRankingForMatch,
  UNRANK_PLAYER,
} from "../../lib/levelRating";
import { Modal, Button, Badge } from "../ui";

// Visuel de présence par joueur — mêmes couleurs que le panneau "Réponses
// des joueurs" (Availability.jsx), pour repérer d'un coup d'œil qui a
// répondu "présent" à cette session. Un joueur ayant répondu "absent" ne
// peut pas être assigné (voir isAbsent plus bas).
const PRESENCE_META = {
  present: { dot: "bg-emerald-500", text: "text-emerald-700", label: "Présent" },
  unknown: { dot: "bg-amber-500", text: "text-amber-700", label: "Incertain" },
  absent: { dot: "bg-rose-500", text: "text-rose-500", label: "Absent" },
};
const NO_RESPONSE_META = { dot: "bg-stone-300", text: "text-[var(--color-text-faint)]", label: "Pas répondu" };
// Ordre d'affichage : présents d'abord, puis incertains, puis ceux qui n'ont
// pas répondu, puis absents en dernier (non assignables).
const PRESENCE_RANK = { present: 0, unknown: 1, absent: 3 };

// ── Remplacement d'un joueur APRÈS qu'un score (ou « Pas de score ») ait été
// encodé (ajouté le 25/09/2026) ─────────────────────────────────────────────
// Le Niveau des 4 joueurs a alors déjà été calculé avec le joueur qu'on
// retire (`match.levelDeltas`). Sans correction, il garderait ces points pour
// un match qu'il n'a pas joué — et ré-enregistrer le score n'y changerait
// rien, puisque l'annulation ne concerne que les 4 joueurs ACTUELS du match.
// Cette fonction (pure, aucune écriture) : 1) annule l'ancien ajustement pour
// TOUS les joueurs qui l'avaient reçu (donc aussi le joueur retiré) ;
// 2) recalcule le match avec la nouvelle composition. Retourne
// `{ levelDeltas, playerUpdates }` (levelDeltas peut être vide) ou `null` si
// le recalcul est impossible (composition incohérente) — l'appelant abandonne
// alors sans rien écrire.
export function recomputeLevelsAfterReplacement({ match, newParticipants, players, matches }) {
  const previous = match.levelDeltas;
  if (!previous || Object.keys(previous).length === 0) return { levelDeltas: null, playerUpdates: {} };
  const playersById = Object.fromEntries(players.map((p) => [p.id, p]));

  const cancelled = cancelRankingForMatch({ previousLevelDeltas: previous, playersById });
  const cancelUpdates = cancelled ? cancelled.playerUpdates : {};

  // États des joueurs APRÈS annulation, pour que le recalcul parte de là.
  const afterCancel = { ...playersById };
  Object.entries(cancelUpdates).forEach(([id, u]) => {
    const base = { ...afterCancel[id] };
    if (u === UNRANK_PLAYER) {
      delete base.internalScore;
      delete base.internalScoreReliability;
    } else {
      Object.assign(base, u);
    }
    afterCancel[id] = base;
  });

  const teamAIds = newParticipants.filter((p) => p.team === "A").map((p) => p.playerId);
  const teamBIds = newParticipants.filter((p) => p.team === "B").map((p) => p.playerId);
  const hasScore = hasMatchScore(match);
  const bonusOnly = !hasScore && match.matchType === "Amical";
  if (!hasScore && !bonusOnly) return { levelDeltas: null, playerUpdates: cancelUpdates };

  const fresh = computeRankingUpdateForMatch({
    teamAIds,
    teamBIds,
    playersById: afterCancel,
    sets: match.scores,
    winningTeam: match.winningTeam ?? null,
    previousLevelDeltas: null,
    matches,
    match: { ...match, participants: newParticipants },
    bonusOnly,
  });
  if (!fresh) return null;
  return {
    levelDeltas: Object.keys(fresh.levelDeltas).length > 0 ? fresh.levelDeltas : null,
    playerUpdates: { ...cancelUpdates, ...fresh.playerUpdates },
  };
}

export function PickPlayerModal({ match, team, courtSide, currentParticipant, onClose }) {
  const { players, matches, isAdmin } = useAppData();
  const [saving, setSaving] = useState(false);
  // Joueur choisi en attente de confirmation (remplacement d'un joueur dont
  // le paiement est déjà marqué, ou dont le Niveau a déjà été calculé).
  const [pendingPlayer, setPendingPlayer] = useState(null);

  // Réponses de présence pour cette session — écrites sur chaque terrain de
  // la session (voir setSessionAvailability dans lib/availability.js), donc
  // déjà disponibles directement sur ce match.
  const availability = match.availability || {};

  // Joueurs déjà engagés sur un AUTRE match le même jour (double terrain, etc.).
  const conflictByPlayerId = useMemo(() => {
    const map = new Map();
    matches.forEach((m) => {
      if (m.id === match.id || m.date !== match.date) return;
      (m.participants || []).forEach((p) => {
        if (!map.has(p.playerId)) map.set(p.playerId, m);
      });
    });
    return map;
  }, [matches, match.id, match.date]);

  // Joueurs déjà présents sur CE match, sur une autre place.
  const takenElsewhereIds = new Set(
    (match.participants || [])
      .filter((p) => p.playerId !== currentParticipant?.playerId)
      .map((p) => p.playerId)
  );

  // Joueurs placés sur un AUTRE terrain de la même session (23/12/2026) : on
  // peut les échanger avec cette place. playerId -> match où ils se trouvent.
  const sessionCourtByPlayerId = useMemo(() => {
    const map = new Map();
    getOtherSessionCourts(match, matches).forEach((m) => {
      // Joueur actuel déjà aussi sur ce terrain-là : l'échange l'y mettrait deux fois.
      if (
        currentParticipant &&
        (m.participants || []).some((p) => p.playerId === currentParticipant.playerId)
      )
        return;
      (m.participants || []).forEach((p) => {
        if (!map.has(p.playerId)) map.set(p.playerId, m);
      });
    });
    return map;
  }, [matches, match, currentParticipant]);
  const courtName = (m) => (m.court ? `Terrain ${m.court}` : m.location || "autre terrain");

  // Après un match (terminé, ou score déjà encodé), une place occupée ne peut
  // plus qu'être ÉCHANGÉE au sein de la session : ni retrait ni remplacement
  // par quelqu'un d'extérieur, qui fausseraient la compta (demande de Max,
  // 23/12/2026). Une place vide reste assignable (match créé après coup).
  // Exception : l'admin (pas le coach) garde la main pour corriger.
  const matchPlayed = getMatchTiming(match) === "finished" || hasMatchScore(match);
  const swapOnly = Boolean(currentParticipant) && matchPlayed && !isAdmin;

  const filteredPlayers = players
    .filter(
      (p) =>
        !swapOnly ||
        p.id === currentParticipant.playerId ||
        takenElsewhereIds.has(p.id) ||
        sessionCourtByPlayerId.has(p.id)
    )
    .sort((a, b) => {
      const ra = PRESENCE_RANK[availability[a.id]] ?? 2;
      const rb = PRESENCE_RANK[availability[b.id]] ?? 2;
      return ra - rb || a.name.localeCompare(b.name);
    });

  const currentPaid =
    currentParticipant &&
    (currentParticipant.paidStatus === "paid" || currentParticipant.paidStatus === "owed");
  const hasLevelImpact = Boolean(match.levelDeltas && Object.keys(match.levelDeltas).length > 0);

  // Écrit le remplacement. `inheritPayment` : le remplaçant reprend le statut
  // de paiement ET le créancier du joueur remplacé (la compta ne bouge pas).
  const apply = async (player, inheritPayment) => {
    // Corrigé le 02/09/2026 (audit paiements) : un joueur qui change de place
    // sur le MÊME match garde son statut de paiement existant.
    const existingEntryForPlayer = (match.participants || []).find(
      (p) => p.playerId === player.id
    );
    setSaving(true);
    try {
      const remaining = (match.participants || []).filter(
        (p) => p.playerId !== currentParticipant?.playerId && p.playerId !== player.id
      );
      const newParticipant = {
        playerId: player.id,
        name: player.name,
        paidStatus: inheritPayment
          ? currentParticipant.paidStatus
          : existingEntryForPlayer?.paidStatus || "unpaid",
        creditorId: inheritPayment
          ? currentParticipant.creditorId ?? null
          : existingEntryForPlayer?.creditorId ?? null,
        ...(!inheritPayment && existingEntryForPlayer?.paymentClaim
          ? { paymentClaim: existingEntryForPlayer.paymentClaim }
          : {}),
        team,
        courtSide,
      };
      const newParticipants = [...remaining, newParticipant];
      const matchUpdate = { participants: newParticipants };
      let playerUpdates = {};
      let plainLevelDeltas = null; // même valeur que matchUpdate.levelDeltas, sans le marqueur deleteField()

      const isReplacement = currentParticipant && currentParticipant.playerId !== player.id;
      // Manches supplémentaires (voir lib/rounds.js) : elles ont leur propre
      // composition, jamais modifiée ici. Si le joueur remplacé y figure, un
      // remplacement dans la seule manche 1 laisserait des données
      // incohérentes (bonus d'assiduité, niveau) : on refuse, sans rien écrire.
      if (
        isReplacement &&
        getRounds(match).some((r) =>
          (Array.isArray(r.participants) ? r.participants : []).some(
            (p) => p.playerId === currentParticipant.playerId
          )
        )
      ) {
        alert(
          `${currentParticipant.name} figure aussi dans une manche supplémentaire de ce match : le remplacement n'est pas possible ici. Rien n'a été modifié.`
        );
        return;
      }
      if (isReplacement && hasLevelImpact) {
        const result = recomputeLevelsAfterReplacement({
          match,
          newParticipants,
          players,
          matches,
        });
        if (!result) {
          alert(
            "Impossible de recalculer le Niveau de ce match avec cette composition. Rien n'a été modifié."
          );
          return;
        }
        matchUpdate.levelDeltas = result.levelDeltas || deleteField();
        plainLevelDeltas = result.levelDeltas || null;
        playerUpdates = result.playerUpdates;
      }

      // Ajouté le 02/11/2026 : placer un joueur sur la composition (admin ou
      // coach) vaut réponse « Présent » s'il n'avait pas encore répondu ou
      // avait répondu « Je ne sais pas encore ». Écrit sur TOUS les terrains
      // de la session (même règle que setSessionAvailability), dans le même
      // envoi Firebase — aucune écriture supplémentaire. Jamais sur un match
      // déjà terminé (remplacement après coup) ; un joueur « absent » ne peut
      // de toute façon pas être placé, et un joueur « en réserve » garde son
      // statut (il compte déjà comme présent).
      const currentStatus = availability[player.id];
      const shouldMarkPresent =
        getMatchTiming(match) !== "finished" &&
        (currentStatus === undefined || currentStatus === "unknown");
      const otherSessionMatchIds = [];
      if (shouldMarkPresent) {
        matchUpdate[`availability.${player.id}`] = "present";
        const session =
          groupMatchesBySession(matches).find((group) => group.some((m) => m.id === match.id)) ||
          [];
        session.forEach((m) => {
          if (m.id !== match.id) otherSessionMatchIds.push(m.id);
        });
      }

      const batch = writeBatch(db);
      batch.update(doc(db, "matches", match.id), matchUpdate);
      otherSessionMatchIds.forEach((id) => {
        batch.update(doc(db, "matches", id), { [`availability.${player.id}`]: "present" });
      });
      Object.entries(playerUpdates).forEach(([playerId, update]) => {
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
      // Remplacement d'un joueur déjà noté : si une manche POSTÉRIEURE de la
      // soirée a déjà son niveau calculé, on rejoue la soirée dans l'ordre
      // (voir src/lib/sessionResync.js — 0 écriture en plus dans le cas normal).
      if (isReplacement && hasLevelImpact) {
        addSessionResyncToBatch({
          batch,
          matches,
          players,
          matchId: match.id,
          roundIndex: 0,
          matchPatch: {
            participants: newParticipants,
            levelDeltas: plainLevelDeltas,
          },
          rankingResult: { playerUpdates },
        });
      }
      await batch.commit();
      logActivity(
        "composition",
        currentParticipant
          ? `${currentParticipant.name} remplacé par ${player.name} — ${matchLabel(match)}`
          : `${player.name} placé sur le terrain — ${matchLabel(match)}`
      );
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Échange de places (ajouté le 14/11/2026) ─────────────────────────────
  // Choisir un joueur DÉJÀ sur ce terrain l'échange avec la place touchée
  // (ou l'y déplace si elle est vide). Seuls `team` et `courtSide` changent :
  // chaque joueur garde son statut de paiement et son créancier, la compta
  // n'est donc jamais touchée. Cas typique : la composition réelle diffère de
  // celle encodée (« c'était Adri & Raphaël contre Donald & Jean ») et il faut
  // la corriger avant/après l'encodage du score, sans retirer personne.
  // Si le Niveau du match est déjà calculé et que les équipes changent, il est
  // recalculé avec la vraie composition (même mécanisme qu'un remplacement).
  const swap = async (player) => {
    const other = (match.participants || []).find((p) => p.playerId === player.id);
    if (!other) return;
    setSaving(true);
    try {
      const newParticipants = (match.participants || []).map((p) => {
        if (p.playerId === other.playerId) return { ...p, team, courtSide };
        if (currentParticipant && p.playerId === currentParticipant.playerId) {
          return { ...p, team: other.team ?? null, courtSide: other.courtSide ?? null };
        }
        return p;
      });
      const teamsChanged = other.team !== team;
      const matchUpdate = { participants: newParticipants };
      let playerUpdates = {};
      let plainLevelDeltas = null;
      const needsLevelRecompute = teamsChanged && hasLevelImpact;
      if (needsLevelRecompute) {
        const result = recomputeLevelsAfterReplacement({
          match,
          newParticipants,
          players,
          matches,
        });
        if (!result) {
          alert(
            "Impossible de recalculer le Niveau de ce match avec cette composition. Rien n'a été modifié."
          );
          return;
        }
        matchUpdate.levelDeltas = result.levelDeltas || deleteField();
        plainLevelDeltas = result.levelDeltas || null;
        playerUpdates = result.playerUpdates;
      }

      const batch = writeBatch(db);
      batch.update(doc(db, "matches", match.id), matchUpdate);
      Object.entries(playerUpdates).forEach(([playerId, update]) => {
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
      if (needsLevelRecompute) {
        addSessionResyncToBatch({
          batch,
          matches,
          players,
          matchId: match.id,
          roundIndex: 0,
          matchPatch: {
            participants: newParticipants,
            levelDeltas: plainLevelDeltas,
          },
          rankingResult: { playerUpdates },
        });
      }
      await batch.commit();
      logActivity(
        "composition",
        currentParticipant
          ? `${other.name} et ${currentParticipant.name} ont échangé leurs places (paiements inchangés) — ${matchLabel(match)}`
          : `${other.name} changé de place (paiement inchangé) — ${matchLabel(match)}`
      );
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Échange entre deux terrains de la même session (ajouté le 23/12/2026) ──
  // Même principe que `swap`, mais les deux joueurs changent de match : chacun
  // emporte son paiement et son créancier (voir lib/courtSwap.js).
  const swapAcrossCourts = async (player, otherMatch) => {
    const result = computeCourtSwap({
      match,
      otherMatch,
      playerId: player.id,
      currentPlayerId: currentParticipant?.playerId ?? null,
      team,
      courtSide,
      matches,
      players,
    });
    if (result.error) {
      alert(result.error);
      return;
    }
    const incoming = otherMatch.participants.find((p) => p.playerId === player.id);
    const isMarked = (p) => p?.paidStatus === "paid" || p?.paidStatus === "owed";
    if (
      courtsHaveDifferentAccounting(match, otherMatch) &&
      (isMarked(incoming) || isMarked(currentParticipant)) &&
      !window.confirm(
        "Ces deux terrains n'ont pas le même tarif ou abonnement, et un paiement est déjà marqué. Le paiement suivra le joueur : les montants de la comptabilité vont changer.\n\nContinuer quand même ?"
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const batch = writeBatch(db);
      Object.entries(result.matchUpdates).forEach(([id, fields]) => {
        const update = { ...fields };
        if (update.levelDeltas === null) update.levelDeltas = deleteField();
        batch.update(doc(db, "matches", id), update);
      });
      Object.entries(result.playerUpdates).forEach(([playerId, update]) => {
        batch.update(
          doc(db, "players", playerId),
          update === UNRANK_PLAYER
            ? { internalScore: deleteField(), internalScoreReliability: deleteField() }
            : update
        );
      });
      await batch.commit();
      logActivity(
        "composition",
        currentParticipant
          ? `${incoming.name} (${courtName(otherMatch)}) et ${currentParticipant.name} (${courtName(match)}) ont échangé leurs terrains (paiements conservés) — ${matchLabel(match)}`
          : `${incoming.name} déplacé depuis ${courtName(otherMatch)} (paiement conservé) — ${matchLabel(match)}`
      );
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // Choisir un joueur assigne immédiatement cette place et referme la fenêtre,
  // sauf si le joueur remplacé a un paiement marqué ou un Niveau déjà calculé :
  // on demande alors d'abord quoi faire (voir le panneau de confirmation).
  const pick = async (player) => {
    if (player.id === currentParticipant?.playerId) {
      onClose();
      return;
    }
    if (takenElsewhereIds.has(player.id)) {
      await swap(player);
      return;
    }
    const otherCourt = sessionCourtByPlayerId.get(player.id);
    if (otherCourt) {
      await swapAcrossCourts(player, otherCourt);
      return;
    }
    if (swapOnly) return;
    if (currentParticipant && (currentPaid || hasLevelImpact)) {
      setPendingPlayer(player);
      return;
    }
    await apply(player, false);
  };

  const remove = async () => {
    if (!currentParticipant || swapOnly) return;
    // Corrigé le 02/09/2026 (audit paiements) : retirer un joueur déjà marqué
    // payé efface définitivement cette information (le statut ne vit que
    // dans cette entrée `participants[]`, pas ailleurs) — on prévient avant
    // d'agir plutôt que de le faire disparaître silencieusement. Étendu le
    // 04/09/2026 au statut "owed" (dette assignée à un créancier précis).
    if (currentParticipant.paidStatus === "paid" || currentParticipant.paidStatus === "owed") {
      const message =
        currentParticipant.paidStatus === "paid"
          ? `${currentParticipant.name} avait déjà été marqué comme ayant payé sa part de ce match. Le retirer effacera cette information de paiement.\n\nPour simplement le changer de place, annulez et touchez dans la liste le joueur avec qui l'échanger : la compta n'est alors pas touchée.\n\nRetirer quand même ?`
          : `${currentParticipant.name} avait une dette assignée à un créancier pour ce match. Le retirer effacera cette assignation.\n\nPour simplement le changer de place, annulez et touchez dans la liste le joueur avec qui l'échanger : la compta n'est alors pas touchée.\n\nRetirer quand même ?`;
      const sure = window.confirm(message);
      if (!sure) return;
    } else if (
      matchPlayed &&
      !window.confirm(
        `Ce match est déjà joué : retirer ${currentParticipant.name} supprimera sa part de la comptabilité.\n\nRetirer quand même ?`
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const remaining = (match.participants || []).filter(
        (p) => p.playerId !== currentParticipant.playerId
      );
      await updateDoc(doc(db, "matches", match.id), { participants: remaining });
      // Le journal précise désormais (14/11/2026) quand un paiement est effacé,
      // pour pouvoir retrouver après coup pourquoi un joueur repasse « impayé ».
      const paymentNote =
        currentParticipant.paidStatus === "paid"
          ? " (paiement effacé)"
          : currentParticipant.paidStatus === "owed"
          ? " (dette assignée effacée)"
          : "";
      logActivity(
        "composition",
        `${currentParticipant.name} retiré du terrain${paymentNote} — ${matchLabel(match)}`
      );
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={
        swapOnly
          ? "Échanger ce joueur"
          : currentParticipant
          ? "Remplacer ce joueur"
          : "Assigner un joueur"
      }
      onClose={onClose}
      footer={
        <>
          {currentParticipant && !swapOnly && (
            <Button variant="danger" onClick={remove} disabled={saving}>
              Retirer
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
        </>
      }
    >
      {pendingPlayer && currentParticipant ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            Remplacer <strong>{currentParticipant.name}</strong> par{" "}
            <strong>{pendingPlayer.name}</strong> ?
          </p>
          {currentPaid && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-[var(--color-text-dim)]">
                {currentParticipant.name}{" "}
                {currentParticipant.paidStatus === "paid"
                  ? "est marqué comme ayant payé sa part"
                  : "a une dette assignée à un créancier"}{" "}
                pour ce match. Que doit devenir ce paiement ?
              </p>
              <Button onClick={() => apply(pendingPlayer, true)} disabled={saving}>
                {pendingPlayer.name} reprend le même paiement (compta inchangée)
              </Button>
              <Button
                variant="secondary"
                onClick={() => apply(pendingPlayer, false)}
                disabled={saving}
              >
                Repartir à zéro (efface le paiement de {currentParticipant.name})
              </Button>
            </div>
          )}
          {hasLevelImpact && (
            <p className="text-xs text-[var(--color-text-dim)]">
              Le Niveau de ce match sera recalculé : {currentParticipant.name} perd les points de
              ce match, {pendingPlayer.name} les reçoit.
            </p>
          )}
          {!currentPaid && (
            <Button onClick={() => apply(pendingPlayer, false)} disabled={saving}>
              Confirmer le remplacement
            </Button>
          )}
          <Button variant="secondary" onClick={() => setPendingPlayer(null)} disabled={saving}>
            Retour à la liste
          </Button>
        </div>
      ) : (
      <>
      <p className="text-xs text-[var(--color-text-dim)] mb-2">
        Choisissez un joueur pour cette place — {formatDateFR(match.date)}
        {match.time ? ` à ${match.time}` : ""}. La fenêtre se referme dès votre choix. Un joueur
        déjà placé dans cette session, même sur un autre terrain, échange sa place avec celle-ci
        (paiements conservés).
        {swapOnly &&
          " Le match est joué : seuls les échanges entre joueurs de la session sont possibles, pour ne pas fausser la comptabilité."}
      </p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-3">
        {Object.entries(PRESENCE_META).map(([key, meta]) => (
          <span key={key} className="flex items-center gap-1 text-[10px] text-[var(--color-text-faint)]">
            <span className={cn("w-2 h-2 rounded-full shrink-0", meta.dot)} />
            {meta.label}
          </span>
        ))}
        <span className="flex items-center gap-1 text-[10px] text-[var(--color-text-faint)]">
          <span className={cn("w-2 h-2 rounded-full shrink-0", NO_RESPONSE_META.dot)} />
          {NO_RESPONSE_META.label}
        </span>
      </div>

      <div className="flex flex-col gap-2 max-h-80 overflow-y-auto pm-scroll-visible pr-1">
        {filteredPlayers.length === 0 ? (
          <p className="text-xs text-[var(--color-text-faint)] italic py-2">
            Aucun joueur enregistré.
          </p>
        ) : (
          filteredPlayers.map((p) => {
            const isCurrent = p.id === currentParticipant?.playerId;
            const dayConflict = !isCurrent ? conflictByPlayerId.get(p.id) : null;
            const inThisMatch = !isCurrent && takenElsewhereIds.has(p.id);
            const isAbsent = !isCurrent && availability[p.id] === "absent";
            const otherCourt =
              !isCurrent && !inThisMatch ? sessionCourtByPlayerId.get(p.id) : null;
            const canSwap = inThisMatch || Boolean(otherCourt);
            // Un joueur déjà placé dans cette session reste cliquable : il échange sa place
            // avec celle-ci (voir swap / swapAcrossCourts), même s'il est noté absent ou ailleurs.
            const disabled =
              saving || (!canSwap && (Boolean(dayConflict) || isAbsent));
            const presenceMeta = PRESENCE_META[availability[p.id]] || NO_RESPONSE_META;
            return (
              <button
                key={p.id}
                type="button"
                disabled={disabled}
                onClick={() => pick(p)}
                className={cn(
                  "flex items-center gap-2.5 p-2.5 rounded-xl border text-left text-sm transition-colors",
                  isCurrent
                    ? "border-[var(--color-lime)]/60 bg-[var(--color-lime)]/10"
                    : disabled
                    ? "border-[var(--color-border)] bg-[var(--color-surface-2)]/50 opacity-50 cursor-not-allowed"
                    : canSwap
                    ? "border-sky-200 bg-sky-50/60 hover:border-sky-400"
                    : "border-[var(--color-border)] bg-[var(--color-surface-2)] hover:border-sky-300"
                )}
              >
                <span
                  className={cn("w-2 h-2 rounded-full shrink-0", presenceMeta.dot)}
                  title={presenceMeta.label}
                />
                <span className="flex-1 min-w-0 truncate">
                  {p.emoji} {p.name}
                </span>
                {isCurrent && (
                  <Badge tone="lime" className="!text-[10px] shrink-0">
                    Actuel
                  </Badge>
                )}
                {dayConflict && !canSwap && (
                  <span className="text-[10px] text-[var(--color-text-faint)] shrink-0 text-right">
                    Déjà sur {dayConflict.location || "un autre terrain"}
                    {dayConflict.time ? ` · ${dayConflict.time}` : ""}
                  </span>
                )}
                {inThisMatch && (
                  <span className="text-[10px] font-semibold text-sky-700 shrink-0">
                    ⇄ Échanger
                  </span>
                )}
                {otherCourt && (
                  <span className="text-[10px] font-semibold text-sky-700 shrink-0 text-right">
                    ⇄ {currentParticipant ? "Échanger" : "Déplacer ici"} · {courtName(otherCourt)}
                  </span>
                )}
                {!dayConflict && !canSwap && !isCurrent && (
                  <span className={cn("text-[10px] font-semibold shrink-0", presenceMeta.text)}>
                    {presenceMeta.label}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
      </>
      )}
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Ajouté le 25/09/2026 — « Échanger des joueurs » sur un match DÉJÀ TERMINÉ
// (admin uniquement). Ouvert depuis l'engrenage d'un match dans « Dernier
// résultat » / « Reste de la saison » (SessionCard → CompactMatchResult), où
// les places ne sont pas cliquables. Montre les 4 places ; un clic sur l'une
// d'elles ouvre PickPlayerModal, qui gère paiement et Niveau.
// ─────────────────────────────────────────────────────────────────────────
export function ReplacePlayerModal({ match, onClose }) {
  const { players, isAdmin } = useAppData();
  const [pickSlot, setPickSlot] = useState(null); // définition de place (COURT_SLOT_DEFS) | null
  const slots = getCourtSlots(match);
  const playerById = (id) => players.find((p) => p.id === id);

  const renderSlot = (def) => {
    const participant = slots[def.key];
    return (
      <PlayerSlotCard
        key={def.key}
        participant={participant}
        playerRecord={participant ? playerById(participant.playerId) : null}
        canAssign
        canSelfManage={false}
        isSelfSlot={false}
        canPay={false}
        isCreditorParticipant={false}
        trackPayments={false}
        matchStarted
        slotTeam={def.team}
        slotSide={def.side}
        isWinningTeam={Boolean(match.winningTeam) && match.winningTeam === def.team}
        isAdmin={isAdmin}
        onAssignClick={() => setPickSlot(def)}
        onSelfClick={() => {}}
        onPayClick={() => {}}
      />
    );
  };

  const pickedParticipant = pickSlot ? slots[pickSlot.key] || null : null;

  return (
    <Modal
      title={isAdmin ? "Corriger la composition" : "Échanger des joueurs"}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      <p className="text-xs text-[var(--color-text-dim)] mb-3">
        {formatDateFR(match.date)}
        {match.time ? ` à ${match.time}` : ""}. Touchez la place d'un joueur, puis choisissez
        avec qui l'échanger parmi les joueurs de la session, sur ce terrain ou un autre. Chacun
        garde son paiement.
        {isAdmin &&
          " En tant qu'admin, vous pouvez aussi remplacer ou retirer un joueur : la comptabilité peut alors changer."}
      </p>
      <div className="grid grid-cols-2 gap-2 mb-2">
        {renderSlot(COURT_SLOT_DEFS[0])}
        {renderSlot(COURT_SLOT_DEFS[1])}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {renderSlot(COURT_SLOT_DEFS[2])}
        {renderSlot(COURT_SLOT_DEFS[3])}
      </div>
      {pickSlot && (
        <PickPlayerModal
          match={match}
          team={pickSlot.team}
          courtSide={pickSlot.side}
          currentParticipant={pickedParticipant}
          onClose={() => setPickSlot(null)}
        />
      )}
    </Modal>
  );
}
