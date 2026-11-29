// ─────────────────────────────────────────────────────────────────────────
// Carte d'un terrain : 4 places, filet/score au centre, engrenage
// paramètres (admin), auto-inscription des joueurs, paiements.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { collection, addDoc, doc, updateDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { cn } from "../../lib/utils";
import { COURT_SLOT_DEFS, SELF_REGISTRATION_WINDOW_DAYS, WITHDRAWAL_RESOLVE_DELAY_MINUTES } from "../../lib/constants";
import {
  getMatchTiming,
  hasMatchScore,
  getSetDisplay,
  getCourtSlots,
  daysUntilMatch,
  getSessionCreditorIds,
  isPlayerMatchCreditor,
} from "../../lib/matchLogic";
import { isPresenceFrozen } from "../../lib/availability";
import { useAppData } from "../../context/AppContext";
import { canEditExistingScore } from "../../lib/permissions";
import Icon from "../icons/Icon";
import { Card, Badge, Button } from "../ui";
import { PlayerSlotCard } from "./PlayerSlotCard";
import { PlayerAvatar } from "../players/PlayerAvatar";
import { EndMatchModal } from "./EndMatchModal";
import { PickPlayerModal } from "./PickPlayerModal";
import { EditMatchDateTimeModal, CourtSettingsMenu, DeleteMatchConfirmModal } from "./MatchSettingsModals";
import { PaymentModal } from "./PaymentModal";

function StatusBadge({ match, now }) {
  const timing = getMatchTiming(match, now);
  // Match reporté "à une date inconnue" (voir MatchSettingsModals.jsx) :
  // pastille dédiée, prioritaire sur tout calcul basé sur l'ancienne date.
  if (timing === "tbd") return <Badge tone="unpaid">⏳ Date à définir</Badge>;
  if (timing === "ongoing")
    return (
      <Badge tone="lime" className="pm-pulse">
        ● En cours
      </Badge>
    );
  if (timing === "finished") return <Badge tone="neutral">Terminé</Badge>;
  // Matchs à venir : plus de pastille "À venir" (retiré à la demande de Max).
  return null;
}

export function CourtPanel({ match, now }) {
  const { isAdmin, perms, connectedPlayer, players, matches, presenceLockHours } = useAppData();
  const [showEnd, setShowEnd] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showDateTime, setShowDateTime] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pickSlot, setPickSlot] = useState(null); // { team, courtSide, participant } | null
  const [paymentTarget, setPaymentTarget] = useState(null);
  const [selfBusy, setSelfBusy] = useState(false);

  const participants = match.participants || [];
  const isParticipant = participants.some((p) => p.playerId === connectedPlayer.id);
  const timing = getMatchTiming(match, now);
  const finished = timing === "finished";
  const tbd = timing === "tbd";
  // Un créancier (de ce match précis, ou global à défaut de données de
  // session — voir isPlayerMatchCreditor) peut, uniquement tant que ce match
  // est "à une date inconnue", lui attribuer lui-même une nouvelle date sans
  // passer par un admin (voir le bouton ⚙️ plus bas, et
  // MatchSettingsModals.jsx → CourtSettingsMenu `dateOnly`).
  const isMatchCreditor = isPlayerMatchCreditor(match, matches, players, connectedPlayer.id);
  const canManageTBDDate = !perms.editMatchSettings && tbd && isMatchCreditor;
  const scoreEntered = hasMatchScore(match);
  // Seuls les matchs de la saison en cours ("Saison") ont un système de
  // paiement/créances ; les matchs ponctuels ajoutés en plus n'en ont pas.
  const trackPayments = match.type === "Saison";
  const canManagePayments = trackPayments && perms.managePayments;
  // L'assignation reste possible même après la fin du match (ex. match créé
  // rétroactivement) — seul un admin peut le faire.
  const canAssign = perms.composeCourts;

  // Auto-inscription : un joueur non-admin peut s'ajouter lui-même sur une
  // place libre d'un match PAS ENCORE commencé, et se désinscrire ensuite —
  // avec la même protection anti-double-réservation que pour l'admin.
  // L'admin garde la main en premier : l'auto-inscription ne s'ouvre que
  // dans les SELF_REGISTRATION_WINDOW_DAYS jours précédant le match.
  const alreadyElsewhereToday = matches.some(
    (m) =>
      m.id !== match.id &&
      m.date === match.date &&
      (m.participants || []).some((p) => p.playerId === connectedPlayer.id)
  );
  const withinSelfRegWindow = daysUntilMatch(match, now) <= SELF_REGISTRATION_WINDOW_DAYS;
  const canSelfJoin =
    perms.selfRegisterOnCourt && timing === "upcoming" && !isParticipant && !alreadyElsewhereToday;
  const canSelfLeave = perms.selfRegisterOnCourt && timing === "upcoming" && isParticipant;

  const selfJoin = async (def) => {
    if (!withinSelfRegWindow) {
      alert(
        "Vous ne pouvez pas encore vous inscrire à ce match. Contactez le coach ou l'administrateur pour vous inscrire à ce match."
      );
      return;
    }
    setSelfBusy(true);
    try {
      const newParticipant = {
        playerId: connectedPlayer.id,
        name: connectedPlayer.name,
        paidStatus: "unpaid",
        creditorId: null,
        team: def.team,
        courtSide: def.side,
      };
      await updateDoc(doc(db, "matches", match.id), {
        participants: [...participants, newParticipant],
      });
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSelfBusy(false);
    }
  };

  const selfLeave = async () => {
    // Gel de présence avant match (ajouté le 19/09/2026, voir constants.js →
    // DEFAULT_PRESENCE_LOCK_HOURS, réglable depuis Administration) : trop
    // près du match, un joueur ne peut plus se désinscrire lui-même d'une
    // place — même garde-fou, et même message, que dans AvailabilityButtons
    // (Availability.jsx) pour le rectangle "ma réponse". Même logique que
    // `withinSelfRegWindow` juste au-dessus pour l'inscription : le bouton
    // reste cliquable (voir canSelfLeave, volontairement pas modifié), mais
    // l'action explique pourquoi elle n'aboutit pas plutôt que de disparaître
    // silencieusement.
    if (isPresenceFrozen(match, now, presenceLockHours)) {
      alert(
        `Vous ne pouvez plus vous désinscrire vous-même à moins de ${presenceLockHours}h du match. Prévenez l'équipe sur WhatsApp, ou contactez l'administrateur.`
      );
      return;
    }
    // Corrigé le 02/09/2026 (audit paiements) : le statut de paiement ne vit
    // que dans cette entrée `participants[]` — se désinscrire l'efface
    // définitivement, même si le joueur avait déjà été marqué payé à
    // l'avance. On prévient avant d'agir plutôt que de le faire disparaître
    // silencieusement (s'il se réinscrit ensuite, il repartira sur "Attente").
    // Étendu le 04/09/2026 au statut "owed" (dette assignée à un créancier
    // précis) : la perdre romprait le lien "à qui je dois rembourser".
    const mine = participants.find((p) => p.playerId === connectedPlayer.id);
    if (mine?.paidStatus === "paid" || mine?.paidStatus === "owed") {
      const message =
        mine?.paidStatus === "paid"
          ? "Vous avez déjà été marqué comme ayant payé votre part pour ce match. Vous désinscrire effacera cette information — si vous vous réinscrivez plus tard, il faudra la reconfirmer. Continuer ?"
          : "Votre dette pour ce match avait été assignée à un créancier précis. Vous désinscrire effacera cette assignation — si vous vous réinscrivez plus tard, il faudra la refaire. Continuer ?";
      const sure = window.confirm(message);
      if (!sure) return;
    }
    setSelfBusy(true);
    try {
      const remaining = participants.filter((p) => p.playerId !== connectedPlayer.id);
      await updateDoc(doc(db, "matches", match.id), { participants: remaining });
      // Dossier de désinscription en attente — résolu 3 minutes plus tard
      // (voir resolvePendingWithdrawals) pour ignorer les simples permutations
      // de terrain/équipe le même jour.
      await addDoc(collection(db, "withdrawals"), {
        playerId: connectedPlayer.id,
        playerName: connectedPlayer.name,
        matchId: match.id,
        matchDate: match.date,
        matchTime: match.time,
        matchLocation: match.location || "",
        leftAt: new Date().toISOString(),
        resolveAt: new Date(
          Date.now() + WITHDRAWAL_RESOLVE_DELAY_MINUTES * 60000
        ).toISOString(),
        resolved: false,
      });
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSelfBusy(false);
    }
  };

  // Ajusté le 02/09/2026 (soir, cas réel remonté par Max) : les créanciers
  // "couvrant" une place ne sont plus seulement ceux figés sur CE terrain
  // (`match.creditorIds`), mais ceux de TOUTE la session (même date + heure
  // + club, tous terrains confondus, voir `getSessionCreditorIds`). Sinon un
  // créancier qui finance un autre terrain de la session et qui joue ce
  // jour-là sur CE terrain-ci apparaissait à tort comme un débiteur ordinaire
  // ("Attente") alors qu'il a déjà avancé de l'argent pour le club ce
  // jour-là. Repli sur la liste globale des créanciers pour un match plus
  // ancien sans `creditorIds` (comportement inchangé dans ce cas).
  const creditorPlayerIds =
    getSessionCreditorIds(match, matches) ||
    new Set(players.filter((p) => p.isCreditor === true).map((p) => p.id));
  const playerById = (id) => players.find((p) => p.id === id);

  // Ajout du 02/09/2026 (soir) : petits avatars des créanciers QUI ONT
  // FINANCÉ CE TERRAIN précis, à côté de son nom — contrairement à la
  // pastille "Avancé" sur une place (qui reste admin-only), cette info est
  // VOLONTAIREMENT visible de tous les joueurs : le but est justement qu'un
  // joueur sache qui rembourser, même si le créancier de son propre terrain
  // ne joue pas ou est absent ce jour-là (il peut alors régler avec un autre
  // créancier "du jour", voir PaymentModal.jsx). Uniquement le(s) créancier(s)
  // figé(s) sur CE match précis (`match.creditorIds`) — pas de repli sur la
  // liste globale des créanciers pour un match plus ancien sans ce champ, ce
  // qui afficherait à tort tous les créanciers de l'app sur chaque match.
  const courtCreditorPlayers = (Array.isArray(match.creditorIds) ? match.creditorIds : [])
    .map((id) => playerById(id))
    .filter(Boolean);
  const slots = getCourtSlots(match);

  const renderSlot = (def) => {
    const participant = slots[def.key];
    const isMe = Boolean(participant) && participant.playerId === connectedPlayer.id;
    const isEmpty = !participant;
    const selfClickable = (isEmpty && canSelfJoin) || (isMe && canSelfLeave);
    return (
      <PlayerSlotCard
        key={def.key}
        participant={participant}
        playerRecord={participant ? playerById(participant.playerId) : null}
        canAssign={canAssign}
        canSelfManage={selfClickable}
        isSelfSlot={isMe}
        // 25/10/2026 (rôles, étape 1) : personne ne marque SA PROPRE place
        // payée (un créancier pouvait sinon effacer sa dette envers un autre
        // créancier en se déclarant "payé à moi-même") — c'est un autre
        // créancier ou l'admin qui le fait. Une place couverte par un
        // créancier de la session n'a de toute façon rien à payer.
        canPay={canManagePayments && !isMe}
        isCreditorParticipant={participant ? creditorPlayerIds.has(participant.playerId) : false}
        trackPayments={trackPayments}
        matchStarted={timing === "ongoing" || finished}
        slotTeam={def.team}
        slotSide={def.side}
        isWinningTeam={Boolean(match.winningTeam) && match.winningTeam === def.team}
        isAdmin={isAdmin}
        onAssignClick={() => setPickSlot({ team: def.team, courtSide: def.side, participant })}
        onSelfClick={() => (isEmpty ? selfJoin(def) : selfLeave())}
        onPayClick={() => setPaymentTarget(participant)}
      />
    );
  };

  return (
    <Card
      className={cn(
        "p-4 pm-rise",
        isParticipant && "border-[var(--color-lime)]/40",
        tbd && "border-amber-300 bg-amber-50/40"
      )}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="font-semibold text-sm truncate">{match.location || "Terrain"}</p>
            {trackPayments && courtCreditorPlayers.length > 0 && (
              <span
                className="flex items-center shrink-0 -space-x-1.5"
                title={`Avancé par ${courtCreditorPlayers.map((p) => p.name).join(", ")}`}
              >
                {courtCreditorPlayers.map((p) => (
                  <span key={p.id} className="rounded-full ring-2 ring-white/90">
                    <PlayerAvatar player={p} size={18} />
                  </span>
                ))}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
            {trackPayments
              ? match.matchFeePerPlayer != null
                ? `${match.matchFeePerPlayer.toLocaleString("fr-FR")} € / joueur`
                : "Tarif non renseigné"
              : "Match ponctuel — hors comptabilité"}
          </p>
        </div>
        <div className="flex items-start gap-1.5 shrink-0">
          <div className="flex flex-col items-end gap-1.5">
            <StatusBadge match={match} now={now} />
          </div>
          {(perms.editMatchSettings || canManageTBDDate) && (
            <button
              type="button"
              onClick={() => setShowSettingsMenu(true)}
              aria-label={canManageTBDDate ? "Attribuer une nouvelle date" : "Paramètres du terrain"}
              className="p-1.5 rounded-full bg-white/90 border border-[var(--color-border)] text-[var(--color-text-dim)] hover:text-[var(--color-blue)] hover:border-[var(--color-blue)]/40"
            >
              <Icon.Settings className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {renderSlot(COURT_SLOT_DEFS[0])}
        {renderSlot(COURT_SLOT_DEFS[1])}
      </div>

      {scoreEntered ? (
        <div className="my-2.5 py-2.5 px-2 rounded-2xl bg-white/85 border border-[var(--color-border)]">
          {(() => {
            const setPairs = ["set1", "set2", "set3"]
              .map((k) => getSetDisplay(match.scores[k]))
              .filter(Boolean)
              .map((disp) => {
                const [a, b] = disp.split("-");
                return { a, b };
              });
            return ["A", "B"].map((teamKey) => {
              const isWinner = match.winningTeam === teamKey;
              return (
                <div
                  key={teamKey}
                  className={cn(
                    "flex items-center justify-center gap-1.5",
                    teamKey === "A" && "mb-1.5"
                  )}
                >
                  <span className="w-4 text-xs text-center shrink-0">{isWinner ? "🏆" : ""}</span>
                  <div className="flex gap-1">
                    {setPairs.map((pair, i) => {
                      const mine = Number(teamKey === "A" ? pair.a : pair.b);
                      const other = Number(teamKey === "A" ? pair.b : pair.a);
                      const wonSet = Number.isFinite(mine) && Number.isFinite(other) && mine > other;
                      const lostSet = Number.isFinite(mine) && Number.isFinite(other) && mine < other;
                      return (
                        <span
                          key={i}
                          className={cn(
                            "w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold pm-mono border",
                            wonSet
                              ? "bg-emerald-100/80 text-emerald-700 border-emerald-300/60"
                              : lostSet
                              ? "bg-rose-100/80 text-rose-700 border-rose-300/60"
                              : "bg-white/60 text-[var(--color-text-dim)] border-[var(--color-border)]"
                          )}
                        >
                          {teamKey === "A" ? pair.a : pair.b}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            });
          })()}
          {match.matchType && (
            <p className="text-center text-[10px] text-[var(--color-text-faint)] mt-1.5">
              {match.matchType}
            </p>
          )}
        </div>
      ) : (
        <div className="relative flex items-center my-2.5">
          <div className="flex-1 h-px bg-[var(--color-border)]" />
          <span className="mx-2 px-2.5 py-1 rounded-full bg-[var(--color-text)] text-white text-[10px] font-bold tracking-wide shrink-0">
            FILET • NET
          </span>
          <div className="flex-1 h-px bg-[var(--color-border)]" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 mb-3">
        {renderSlot(COURT_SLOT_DEFS[2])}
        {renderSlot(COURT_SLOT_DEFS[3])}
      </div>

      {canEditExistingScore(perms, match) && finished && (
        <Button
          variant="secondary"
          className="w-full !py-2 !text-xs"
          onClick={() => setShowEnd(true)}
        >
          {scoreEntered ? "Modifier le score" : "Encoder le score"}
        </Button>
      )}

      {showEnd && <EndMatchModal match={match} onClose={() => setShowEnd(false)} />}
      {showSettingsMenu && (
        <CourtSettingsMenu
          onClose={() => setShowSettingsMenu(false)}
          dateOnly={!perms.editMatchSettings}
          canDelete={perms.deleteMatch}
          onPickDateTime={() => {
            setShowSettingsMenu(false);
            setShowDateTime(true);
          }}
          onPickScore={() => {
            setShowSettingsMenu(false);
            setShowEnd(true);
          }}
          onPickDelete={() => {
            setShowSettingsMenu(false);
            setShowDeleteConfirm(true);
          }}
        />
      )}
      {showDateTime && (
        <EditMatchDateTimeModal match={match} onClose={() => setShowDateTime(false)} />
      )}
      {showDeleteConfirm && (
        <DeleteMatchConfirmModal match={match} onClose={() => setShowDeleteConfirm(false)} />
      )}
      {pickSlot && (
        <PickPlayerModal
          match={match}
          team={pickSlot.team}
          courtSide={pickSlot.courtSide}
          currentParticipant={pickSlot.participant}
          onClose={() => setPickSlot(null)}
        />
      )}
      {paymentTarget && (
        <PaymentModal
          match={match}
          participant={paymentTarget}
          onClose={() => setPaymentTarget(null)}
        />
      )}
    </Card>
  );
}
