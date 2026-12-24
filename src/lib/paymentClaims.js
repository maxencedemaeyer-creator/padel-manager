// ─────────────────────────────────────────────────────────────────────────
// « C'est payé » (24/12/2026) : le joueur qui a une dette signale lui-même
// qu'il a payé ; le créancier concerné valide ou non.
//
// Un seul champ en plus sur le participant du match :
//   paymentClaim: { status: "pending" | "refused", toId, at, wasUnassigned }
// Un signalement ne règle RIEN : la dette reste « owed » (donc comptée comme
// impayée partout) jusqu'à la validation, qui écrit exactement la même chose
// que « Marquer payé ».
//
// Dette pas encore attribuée : signaler « payé à X » l'attribue à X, pour
// qu'elle apparaisse chez X. Un refus ou une annulation la rend de nouveau
// non attribuée (`wasUnassigned`).
//
// Tout passe par une transaction : on repart de l'état réel du match, donc
// un paiement marqué entre-temps n'est jamais écrasé.
// ─────────────────────────────────────────────────────────────────────────
import { doc, runTransaction } from "firebase/firestore";
import { db } from "../firebase";

// Retire le signalement d'un participant : à utiliser dès que son statut de
// paiement est modifié autrement (marqué payé, réattribué, annulé).
export function withoutClaim(participant) {
  const { paymentClaim, ...rest } = participant;
  return rest;
}

const isPending = (p) => p.paidStatus === "owed" && p.paymentClaim?.status === "pending";

// Applique `updater` à la place de chaque dette. `updater` renvoie null si la
// dette a changé entre-temps : dans ce cas rien n'est écrit, pour aucune.
async function updateDebts(items, updater) {
  const matchIds = [...new Set(items.map((i) => i.matchId))];
  await runTransaction(db, async (tx) => {
    const refs = matchIds.map((id) => doc(db, "matches", id));
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    const updates = snaps.map((snap, idx) => {
      const participants = snap.exists() ? snap.data().participants : null;
      const playerIds = items.filter((i) => i.matchId === matchIds[idx]).map((i) => i.playerId);
      let changed = 0;
      const next = (Array.isArray(participants) ? participants : []).map((p) => {
        if (!playerIds.includes(p.playerId)) return p;
        const updated = updater(p);
        if (updated) changed += 1;
        return updated || p;
      });
      if (changed !== playerIds.length) {
        throw new Error("cette dette a changé entre-temps. Rien n'a été modifié.");
      }
      return next;
    });
    updates.forEach((participants, idx) => tx.update(refs[idx], { participants }));
  });
}

const release = (p) =>
  p.paymentClaim.wasUnassigned ? { ...p, paidStatus: "unpaid", creditorId: null } : p;

// Joueur : « j'ai payé ces matchs à ce créancier ».
export function declarePaid(items, toId) {
  const at = new Date().toISOString();
  return updateDebts(items, (p) => {
    const assigned = p.paidStatus === "owed";
    if (p.paidStatus === "paid" || (assigned && p.creditorId !== toId)) return null;
    return {
      ...p,
      paidStatus: "owed",
      creditorId: toId,
      paymentClaim: { status: "pending", toId, at, wasUnassigned: !assigned },
    };
  });
}

// Joueur : « finalement non, je n'ai pas encore payé ».
export function cancelClaim(items) {
  return updateDebts(items, (p) => (isPending(p) ? withoutClaim(release(p)) : null));
}

// Créancier : « oui, j'ai bien reçu l'argent ».
export function acceptClaim(items, creditorId) {
  return updateDebts(items, (p) =>
    isPending(p) && p.creditorId === creditorId
      ? { ...withoutClaim(p), paidStatus: "paid", creditorId }
      : null
  );
}

// Créancier : « non, je n'ai rien reçu » — le joueur le voit et peut
// signaler son paiement à nouveau.
export function refuseClaim(items, creditorId) {
  return updateDebts(items, (p) =>
    isPending(p) && p.creditorId === creditorId
      ? {
          ...release(p),
          paymentClaim: { status: "refused", toId: creditorId, at: new Date().toISOString() },
        }
      : null
  );
}
