// ─────────────────────────────────────────────────────────────────────────
// Échange de joueurs entre deux terrains d'une MÊME session (même date, même
// heure, même club) — ajouté le 23/12/2026.
//
// Calcul pur, aucune écriture : l'appelant (PickPlayerModal.jsx) envoie tout
// dans un seul writeBatch, donc les deux terrains changent ensemble ou pas du
// tout.
//
// - Chaque joueur emporte son statut de paiement et son créancier.
// - Si le Niveau d'un des deux terrains est déjà calculé, toute la soirée est
//   rejouée avec les nouvelles compositions (voir sessionResync.js).
// ─────────────────────────────────────────────────────────────────────────
import { getCourtSlots, getMatchTiming } from "./matchLogic";
import { COURT_SLOT_DEFS } from "./constants";
import { sessionKeyOf } from "./rounds";
import { computeSessionResync } from "./sessionResync";

const hasLevels = (m) => Object.keys(m?.levelDeltas || {}).length > 0;
const isOn = (m, playerId) => (m.participants || []).some((p) => p.playerId === playerId);

// Les AUTRES terrains de la session de ce match. Un match reporté « à une date
// inconnue » garde son ancienne date : il ne fait plus partie de la session.
export function getOtherSessionCourts(match, matches) {
  if (getMatchTiming(match) === "tbd") return [];
  const key = sessionKeyOf(match);
  return (matches || []).filter(
    (m) => m.id !== match.id && sessionKeyOf(m) === key && getMatchTiming(m) !== "tbd"
  );
}

// Le montant d'une place diffère-t-il entre ces deux terrains ? (un paiement
// déjà marqué changerait alors de valeur en suivant le joueur)
export function courtsHaveDifferentAccounting(a, b) {
  return (
    a.type !== b.type ||
    (Number(a.matchFeePerPlayer) || 0) !== (Number(b.matchFeePerPlayer) || 0) ||
    (a.abonnementId || null) !== (b.abonnementId || null)
  );
}

// Amène `playerId` (sur `otherMatch`) à la place `team`/`courtSide` de `match` ;
// `currentPlayerId` (facultatif : place vide) prend sa place en retour.
// Retourne `{ error }` ou `{ matchUpdates, playerUpdates }`, où `matchUpdates`
// associe un id de match aux champs à écrire (`null` = champ à supprimer).
export function computeCourtSwap({
  match,
  otherMatch,
  playerId,
  currentPlayerId = null,
  team,
  courtSide,
  matches,
  players,
}) {
  const incoming = (otherMatch.participants || []).find((p) => p.playerId === playerId);
  const outgoing = currentPlayerId
    ? (match.participants || []).find((p) => p.playerId === currentPlayerId)
    : null;
  if (
    !incoming ||
    (currentPlayerId && !outgoing) ||
    isOn(match, playerId) ||
    (currentPlayerId && isOn(otherMatch, currentPlayerId))
  ) {
    return { error: "La composition a changé entre-temps. Rien n'a été modifié." };
  }

  // Place réellement affichée du joueur (les anciennes données n'ont pas
  // toujours d'équipe ou de côté enregistré).
  const otherSlots = getCourtSlots(otherMatch);
  const otherDef = COURT_SLOT_DEFS.find((d) => otherSlots[d.key]?.playerId === playerId);

  const here = (match.participants || []).filter((p) => p.playerId !== currentPlayerId);
  here.push({ ...incoming, team, courtSide });
  const there = (otherMatch.participants || []).filter((p) => p.playerId !== playerId);
  if (outgoing) {
    there.push({
      ...outgoing,
      team: otherDef?.team ?? incoming.team ?? null,
      courtSide: otherDef?.side ?? incoming.courtSide ?? null,
    });
  }

  const matchUpdates = {
    [match.id]: { participants: here },
    [otherMatch.id]: { participants: there },
  };
  if (!hasLevels(match) && !hasLevels(otherMatch)) return { matchUpdates, playerUpdates: {} };

  const levelError = {
    error:
      "Impossible de recalculer le Niveau de ces matchs avec cette composition. Rien n'a été modifié.",
  };
  const matchesAfter = matches.map((m) =>
    matchUpdates[m.id] ? { ...m, ...matchUpdates[m.id] } : m
  );
  const knownIds = new Set(players.map((p) => p.id));
  const isComplete = (m) =>
    ["A", "B"].every((t) => (m.participants || []).filter((p) => p.team === t).length === 2);
  const levelledCourts = matchesAfter.filter((m) => matchUpdates[m.id] && hasLevels(m));
  if (
    !levelledCourts.every(isComplete) ||
    matchesAfter
      .filter((m) => sessionKeyOf(m) === sessionKeyOf(match))
      .some((m) =>
        [
          ...(m.participants || []).map((p) => p.playerId),
          ...(m.rounds || []).flatMap((r) => (r?.participants || []).map((p) => p.playerId)),
          ...Object.keys(m.levelDeltas || {}),
          ...(m.rounds || []).flatMap((r) => Object.keys(r?.levelDeltas || {})),
        ].some((id) => !knownIds.has(id))
      )
  ) {
    return levelError;
  }

  // Les anciens `levelDeltas` sont encore en place dans `matchesAfter` : le
  // rejeu s'en sert pour retrouver le niveau de chacun AVANT la soirée.
  const resync = computeSessionResync({
    matches: matchesAfter,
    players,
    matchId: match.id,
    force: true,
  });
  (resync?.matchOps || []).forEach(({ matchId, ...fields }) => {
    matchUpdates[matchId] = { ...matchUpdates[matchId], ...fields };
  });
  return { matchUpdates, playerUpdates: resync?.playerUpdates || {} };
}
