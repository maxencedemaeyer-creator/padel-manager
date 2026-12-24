// ─────────────────────────────────────────────────────────────────────────
// Modale "à quel créancier ce joueur a-t-il payé ?" — admin voit tous les
// créanciers, un créancier ne voit que lui-même.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { getCreditorRemainingNet, getAllCreditorPlayerIds, round2 } from "../../lib/stats";
import { cn } from "../../lib/utils";
import { getSessionCreditorIds } from "../../lib/matchLogic";
import { useAppData } from "../../context/AppContext";
import { logActivity, matchLabel, playerName } from "../../lib/activityLog";
import { withoutClaim } from "../../lib/paymentClaims";
import Icon from "../icons/Icon";
import { Modal, EmptyState } from "../ui";
import { PlayerAvatar } from "../players/PlayerAvatar";

export function PaymentModal({ match, participant, onClose }) {
  const { players, matches, abonnements, perms, connectedPlayer } = useAppData();

  // Chantier du 02/09/2026 (attribution figée) + ajustement du même jour :
  // un joueur peut légitimement avoir à rembourser un créancier qui n'est
  // pas celui de SON terrain précis — ex. son créancier est absent ce
  // jour-là, ou il préfère régler avec quelqu'un d'autre. On propose donc
  // en priorité les créanciers de LA SESSION de ce match (même date + heure
  // + club, tous terrains confondus — voir `getSessionCreditorIds`, même
  // regroupement que celui utilisé pour l'affichage des cartes de match),
  // puis TOUS les autres créanciers de l'app en dessous sous "Autres
  // créanciers", pour couvrir tous les cas de figure sans jamais bloquer.
  // Repli pour un match plus ancien (généré avant le chantier du 02/09,
  // donc sans creditorIds, `getSessionCreditorIds` renvoie alors `null`) :
  // aucune suggestion prioritaire, comportement identique à avant (tous les
  // créanciers proposés d'un coup).
  const sessionCreditorIds = getSessionCreditorIds(match, matches);
  const hasAnyCreditorIds = sessionCreditorIds !== null;

  // Corrigé le 02/09/2026 (audit paiements) : un joueur reste proposable ici
  // s'il est ACTUELLEMENT coché "Créancier", OU s'il a financé un abonnement
  // par le passé (`abonnement.creditors[]`, voir getAllCreditorPlayerIds) —
  // même si la case a depuis été décochée sur sa fiche. Sinon, décocher
  // "Créancier" rendait impossible d'attribuer un paiement pour ses anciens
  // matchs déjà financés : il disparaissait purement et simplement des deux
  // listes ci-dessous.
  const allCreditors = players.filter((p) =>
    getAllCreditorPlayerIds(players, abonnements).has(p.id)
  );
  const suggested = hasAnyCreditorIds
    ? allCreditors.filter((c) => sessionCreditorIds.has(c.id))
    : allCreditors;
  const others = hasAnyCreditorIds
    ? allCreditors.filter((c) => !sessionCreditorIds.has(c.id))
    : [];

  // Un créancier non-admin ne peut confirmer un paiement que vers lui-même
  // (il ne peut pas attester à la place d'un autre créancier) — seul
  // l'admin voit l'ensemble des deux listes.
  const visibleSuggested = perms.payToAnyCreditor
    ? suggested
    : suggested.filter((c) => c.id === connectedPlayer.id);
  const visibleOthers = perms.payToAnyCreditor ? others : others.filter((c) => c.id === connectedPlayer.id);

  const [saving, setSaving] = useState(false);

  const confirmPayment = async (creditor) => {
    setSaving(true);
    try {
      // Garde-fou (04/09/2026) : un match très ancien, ou une écriture
      // Firestore interrompue, peut porter un champ "participants" absent ou
      // dans un format inattendu (pas un tableau). Sans ce filet, ".map"
      // plante immédiatement et, faute de mieux, faisait disparaître toute
      // l'app (voir le même correctif déjà appliqué à stats.js/AccountingView
      // le 02/09/2026 pour la cause n°1 identifiée à l'époque).
      const currentParticipants = Array.isArray(match.participants) ? match.participants : [];
      const updatedParticipants = currentParticipants.map((p) =>
        p.playerId === participant.playerId
          ? { ...withoutClaim(p), paidStatus: "paid", creditorId: creditor.id }
          : p
      );
      await updateDoc(doc(db, "matches", match.id), {
        participants: updatedParticipants,
      });
      logActivity(
        "payment",
        `${playerName(players, participant.playerId)} marqué payé à ${creditor.name} — ${matchLabel(match)}`
      );
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // Aperçu de l'effet du choix AVANT de valider (30/10/2026, suite au cas
  // de Donald) : le « reste net à récupérer » de ce créancier, tel qu'il
  // apparaît dans sa comptabilité, avant → après ce paiement. Encaisser une
  // place fait toujours baisser son reste net du prix de la place (s'il
  // tombe sous 0, il a encaissé plus que sa créance : l'écart se règle
  // ensuite par un versement à un autre créancier, voir le bilan de
  // l'abonnement). Aucun appel à Firebase : calcul sur les données déjà
  // chargées.
  const fee = match.matchFeePerPlayer || 0;
  const alreadyPaidTo =
    participant.paidStatus === "paid" ? participant.creditorId || null : null;
  const previewFor = (creditorId) => {
    const before = getCreditorRemainingNet(creditorId, matches, players, abonnements);
    const after = alreadyPaidTo === creditorId ? before : round2(before - fee);
    return { before, after };
  };

  const renderCreditorButton = (c) => {
    const { before, after } = previewFor(c.id);
    const isSelf = c.id === participant.playerId;
    return (
      <button
        key={c.id}
        disabled={saving}
        onClick={() => confirmPayment(c)}
        className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--color-surface-2)] border border-[var(--color-border)] hover:border-[var(--color-lime)]/50 active:scale-[0.98] transition-all disabled:opacity-50"
      >
        <PlayerAvatar player={c} size={40} />
        <span className="flex-1 text-left">
          <span className="block text-sm font-semibold">{c.name}</span>
          <span className="block text-xs text-[var(--color-text-dim)]">
            Reste net : {before.toLocaleString("fr-FR")} € →{" "}
            <span
              className={cn(
                "font-semibold",
                after < 0 ? "text-orange-600" : after === 0 ? "text-emerald-600" : "text-[var(--color-text)]"
              )}
            >
              {after.toLocaleString("fr-FR")} €
            </span>
          </span>
          {isSelf && (
            <span className="block text-[10px] text-[var(--color-text-faint)] mt-0.5">
              Sa place est payée avec sa propre créance.
            </span>
          )}
          {after < 0 && (
            <span className="block text-[10px] text-orange-600 mt-0.5">
              Aura encaissé plus que sa créance : à reverser à un autre créancier.
            </span>
          )}
        </span>
        <Icon.Chevron className="w-4 h-4 text-[var(--color-text-faint)]" />
      </button>
    );
  };

  const nothingToShow = visibleSuggested.length === 0 && visibleOthers.length === 0;

  // Nom affiché : celui de la fiche joueur actuelle, pas l'instantané figé
  // dans participant.name au moment où il a été assigné à sa place sur le
  // terrain (sinon un renommage depuis l'onglet Équipe n'apparaît pas ici).
  const participantName =
    players.find((p) => p.id === participant.playerId)?.name || participant.name;

  return (
    <Modal title="À quel créancier ce joueur a-t-il payé ?" onClose={onClose}>
      <p className="text-sm text-[var(--color-text-dim)] mb-4">
        Paiement de <span className="font-semibold text-[var(--color-text)]">{participantName}</span> —{" "}
        {(match.matchFeePerPlayer || 0).toLocaleString("fr-FR")} €
      </p>
      {nothingToShow ? (
        <EmptyState
          icon={<Icon.Coin className="w-6 h-6" />}
          title="Aucun créancier disponible"
          subtitle="Activez l'option « Créancier » sur au moins un joueur, depuis l'onglet Joueurs."
        />
      ) : (
        <div className="flex flex-col gap-4">
          {visibleSuggested.length > 0 && (
            <div className="flex flex-col gap-2">
              {hasAnyCreditorIds && perms.payToAnyCreditor && (
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)]">
                  Créanciers du jour
                </p>
              )}
              {visibleSuggested.map(renderCreditorButton)}
            </div>
          )}
          {visibleOthers.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)]">
                Autres créanciers
              </p>
              {visibleOthers.map(renderCreditorButton)}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
