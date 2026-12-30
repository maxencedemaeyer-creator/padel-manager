// ─────────────────────────────────────────────────────────────────────────
// Confirmation des scores (30/12/2026) : un joueur encode, les autres joueurs
// de la manche voient le score et répondent « C'est correct » ou « Signaler
// une erreur ». NON bloquant : le score compte tout de suite (stats, niveau),
// et reste valable si personne ne répond. Un signalement prévient l'admin et
// le coach, qui gardent exactement les mêmes droits de correction qu'avant
// (voir lib/permissions.js → canEditExistingScore).
//
// Un seul champ en plus sur le document `matches/{id}` :
//   scoreReviews: {
//     main: { by, at, edited, closed, responses: { [playerId]: { status, note, at } } },
//     r1767000000000: { … }   // une manche supplémentaire (sa date de création)
//   }
// Rangé à part de `rounds` pour qu'une réponse ne réécrive jamais les manches.
// Les scores encodés avant cette date n'ont pas ce champ : rien n'est demandé.
// ─────────────────────────────────────────────────────────────────────────
import { FieldPath, deleteField, doc, runTransaction } from "firebase/firestore";
import { db } from "../firebase";
import { hasMatchScore } from "./matchLogic";
import { expandRounds, getRounds, resultSignature } from "./rounds";

// Après ce délai sans réponse, on ne demande plus rien : le score est accepté.
export const SCORE_REVIEW_DAYS = 7;

// Clé d'une manche. La date de création est stable, contrairement au numéro de
// manche, qui change quand une manche précédente est supprimée.
export function reviewKeyOf(round) {
  if (!round) return "main";
  const t = Date.parse(round.createdAt);
  return Number.isNaN(t) ? null : `r${t}`;
}

// Champs à ajouter à l'écriture d'un score. `before` / `after` :
// { participants, scores } ; `before` vaut null pour une nouvelle manche.
export function reviewUpdateFor({ match, key, by, before, after }) {
  if (!key) return {};
  const path = `scoreReviews.${key}`;
  const existing = match.scoreReviews?.[key];
  // « Pas de score » : rien à confirmer, et un éventuel signalement est réglé.
  if (!hasMatchScore(after)) return existing ? { [path]: deleteField() } : {};
  const hadScore = Boolean(before && hasMatchScore(before));
  const signature = resultSignature(after.participants, after.scores);
  if (hadScore && signature && signature === resultSignature(before.participants, before.scores)) {
    // Enregistré sans rien changer : on ne redemande pas aux joueurs.
    return existing ? { [`${path}.closed`]: true } : {};
  }
  return {
    [path]: {
      by: by || null,
      at: new Date().toISOString(),
      edited: hadScore,
      closed: false,
      responses: {},
    },
  };
}

// Toutes les manches qui ont un score et une demande de confirmation ouverte.
function openReviews(matches) {
  const out = [];
  (matches || []).forEach((match) => {
    if (!match.scoreReviews) return;
    const rounds = getRounds(match);
    expandRounds([match]).forEach((round, roundIndex) => {
      const key = reviewKeyOf(roundIndex > 0 ? rounds[roundIndex - 1] : null);
      const review = key && match.scoreReviews[key];
      if (!review || review.closed || !hasMatchScore(round)) return;
      out.push({ id: `${match.id}|${key}`, match, round, roundIndex, key, review });
    });
  });
  return out.sort((a, b) => String(a.review.at).localeCompare(String(b.review.at)));
}

// Scores que CE joueur doit encore confirmer.
export function getReviewsToAnswer(matches, playerId, now = new Date()) {
  return openReviews(matches).filter(
    ({ round, review }) =>
      review.by !== playerId &&
      !review.responses?.[playerId] &&
      (round.participants || []).some((p) => p.playerId === playerId) &&
      now.getTime() - Date.parse(review.at) <= SCORE_REVIEW_DAYS * 24 * 3600 * 1000
  );
}

// Scores signalés comme faux, à traiter par l'admin ou le coach.
export function getReportedReviews(matches) {
  return openReviews(matches)
    .map((item) => ({
      ...item,
      reports: Object.entries(item.review.responses || {})
        .filter(([, r]) => r?.status === "error")
        .map(([playerId, r]) => ({ playerId, note: r.note || "" })),
    }))
    .filter((item) => item.reports.length > 0);
}

// Transaction : si le score a été corrigé entre-temps, la réponse porterait sur
// un autre score que celui affiché — on n'écrit rien.
async function updateReview({ match, key, review }, path, value) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "matches", match.id);
    const snap = await tx.get(ref);
    const current = snap.exists() ? snap.data().scoreReviews?.[key] : null;
    if (!current || current.at !== review.at) {
      throw new Error("ce score vient d'être modifié. Vérifiez le nouveau score.");
    }
    tx.update(ref, new FieldPath("scoreReviews", key, ...path), value);
  });
}

export function answerReview(item, playerId, status, note = "") {
  return updateReview(item, ["responses", playerId], {
    status,
    note: note.trim(),
    at: new Date().toISOString(),
  });
}

// Admin / coach : le score est juste, le signalement est classé.
export function closeReview(item) {
  return updateReview(item, ["closed"], true);
}
