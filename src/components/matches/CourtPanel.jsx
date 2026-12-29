// ─────────────────────────────────────────────────────────────────────────
// Carte d'un terrain : 4 places posées sur un terrain de padel dessiné (filet
// au centre, score sur le filet), engrenage paramètres (admin),
// auto-inscription des joueurs. Les paiements ne passent plus par cette vue :
// ils se font dans "Ma comptabilité".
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
  isPlayerMatchCreditor,
} from "../../lib/matchLogic";
import { notifyCalendars } from "../../lib/activityLog";
import { isPresenceFrozen } from "../../lib/availability";
import { useAppData } from "../../context/AppContext";
import { canEditExistingScore } from "../../lib/permissions";
import Icon from "../icons/Icon";
import { Card, Badge, Button } from "../ui";
import { PlayerSlotPill } from "./PlayerSlotPill";
import { PlayerAvatar } from "../players/PlayerAvatar";
import { EndMatchModal } from "./EndMatchModal";
import { PickPlayerModal } from "./PickPlayerModal";
import { EditMatchDateTimeModal, CourtSettingsMenu, DeleteMatchConfirmModal } from "./MatchSettingsModals";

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
  const { perms, connectedPlayer, players, matches, presenceLockHours, rankingEnabled } = useAppData();
  const [showEnd, setShowEnd] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showDateTime, setShowDateTime] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pickSlot, setPickSlot] = useState(null); // { team, courtSide, participant } | null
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
      notifyCalendars();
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
      notifyCalendars();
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

  // Pastille Niveau : même règle de visibilité que dans l'onglet Équipe
  // (PlayerRow.jsx) — réglage admin, toujours visible pour qui a seeLevelAlways.
  const showLevel = perms.seeLevelAlways || rankingEnabled;

  const renderSlot = (def) => {
    const participant = slots[def.key];
    const isMe = Boolean(participant) && participant.playerId === connectedPlayer.id;
    const isEmpty = !participant;
    const selfClickable = (isEmpty && canSelfJoin) || (isMe && canSelfLeave);
    return (
      <PlayerSlotPill
        key={def.key}
        participant={participant}
        playerRecord={participant ? playerById(participant.playerId) : null}
        canAssign={canAssign}
        canSelfManage={selfClickable}
        isSelfSlot={isMe}
        slotTeam={def.team}
        isWinningTeam={Boolean(match.winningTeam) && match.winningTeam === def.team}
        showLevel={showLevel}
        onAssignClick={() => setPickSlot({ team: def.team, courtSide: def.side, participant })}
        onSelfClick={() => (isEmpty ? selfJoin(def) : selfLeave())}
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
              className="p-1.5 rounded-full bg-white/90 border border-white/70 text-[var(--color-text-dim)] hover:text-[var(--color-blue)] hover:border-[var(--color-blue)]/40"
            >
              <Icon.Settings className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Terrain de padel : lignes de service réelles (6,95 m du filet), les 4
          places centrées dans les cases de service, Team A / Team B dans les
          fonds de court, filet au milieu (le score s'y pose une fois encodé). */}
      <div className="p-2.5 rounded-2xl bg-[#14408F] mb-3">
        <div className="relative h-[440px] rounded-[4px] border-[3px] border-[#F4F8FF] bg-gradient-to-b from-[#2468D8] via-[#1D5ACB] to-[#2468D8] shadow-lg">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_60%_at_50%_50%,rgba(255,255,255,0.10),transparent_70%)]" />
          {/* Fonds de court */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[15.25%] flex items-center justify-center text-[12px] font-bold uppercase tracking-[0.28em] text-white/90">
            Team A
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-[84.75%] h-[15.25%] flex items-center justify-center text-[12px] font-bold uppercase tracking-[0.28em] text-white/90">
            Team B
          </div>
          {/* Lignes de service et ligne centrale */}
          <span className="absolute inset-x-0 top-[15.25%] h-[2px] bg-[#F4F8FF]" />
          <span className="absolute inset-x-0 top-[84.75%] h-[2px] bg-[#F4F8FF]" />
          <span className="absolute left-[calc(50%-1px)] top-[15.25%] h-[34.75%] w-[2px] bg-[#F4F8FF]" />
          <span className="absolute left-[calc(50%-1px)] top-1/2 h-[34.75%] w-[2px] bg-[#F4F8FF]" />
          {/* Les 4 places : une par case de service */}
          <div className="absolute inset-x-0 top-[15.25%] h-[34.75%] z-[3] grid grid-cols-2 items-center gap-4 px-2">
            {renderSlot(COURT_SLOT_DEFS[0])}
            {renderSlot(COURT_SLOT_DEFS[1])}
          </div>
          <div className="absolute inset-x-0 top-1/2 h-[34.75%] z-[3] grid grid-cols-2 items-center gap-4 px-2">
            {renderSlot(COURT_SLOT_DEFS[2])}
            {renderSlot(COURT_SLOT_DEFS[3])}
          </div>
          {/* Filet */}
          <div className="pointer-events-none absolute -inset-x-[9px] top-1/2 z-[2] h-3 -translate-y-1/2">
            <span
              className="absolute inset-y-0 inset-x-[9px] border-t-[3px] border-white shadow-[0_8px_10px_-2px_rgba(0,0,0,0.35)]"
              style={{
                background:
                  "repeating-linear-gradient(90deg, rgba(255,255,255,0.35) 0 1px, transparent 1px 7px), repeating-linear-gradient(0deg, rgba(255,255,255,0.35) 0 1px, transparent 1px 4px), rgba(10,20,40,0.38)",
              }}
            />
            <i className="absolute left-0 -top-[3px] h-[17px] w-[9px] rounded-[3px] bg-[#1A2238] shadow" />
            <i className="absolute right-0 -top-[3px] h-[17px] w-[9px] rounded-[3px] bg-[#1A2238] shadow" />
          </div>
          {/* Score posé sur le filet : ligne A au-dessus, ligne B en dessous,
              une colonne par set (vert = set gagné, rouge = perdu). */}
          {scoreEntered && (
            <div className="absolute left-1/2 top-1/2 z-[4] flex w-max -translate-x-1/2 -translate-y-1/2 flex-col gap-1 rounded-xl bg-white px-2 py-[5px] text-[var(--color-text)] shadow-lg">
              {(() => {
                const setPairs = ["set1", "set2", "set3"]
                  .map((k) => getSetDisplay(match.scores[k]))
                  .filter(Boolean)
                  .map((disp) => {
                    const [a, b] = disp.split("-");
                    return { a, b };
                  });
                return ["A", "B"].map((teamKey) => (
                  <div key={teamKey} className="flex flex-nowrap items-center gap-1">
                    <span className="w-[18px] shrink-0 text-center text-[10px] font-extrabold text-[var(--color-text-dim)]">
                      {teamKey}
                    </span>
                    {setPairs.map((pair, i) => {
                      const mine = Number(teamKey === "A" ? pair.a : pair.b);
                      const other = Number(teamKey === "A" ? pair.b : pair.a);
                      const wonSet = Number.isFinite(mine) && Number.isFinite(other) && mine > other;
                      const lostSet = Number.isFinite(mine) && Number.isFinite(other) && mine < other;
                      return (
                        <span
                          key={i}
                          className={cn(
                            "w-6 h-6 shrink-0 rounded-[7px] flex items-center justify-center text-[13px] font-bold pm-mono",
                            wonSet
                              ? "bg-emerald-100 text-emerald-700"
                              : lostSet
                              ? "bg-rose-100 text-rose-700"
                              : "bg-[var(--color-surface-2)] text-[var(--color-text-dim)]"
                          )}
                        >
                          {teamKey === "A" ? pair.a : pair.b}
                        </span>
                      );
                    })}
                  </div>
                ));
              })()}
            </div>
          )}
        </div>
      </div>
      {scoreEntered && match.matchType && (
        <p className="text-center text-[10px] text-[var(--color-text-faint)] -mt-1.5 mb-3">
          {match.matchType}
        </p>
      )}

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
    </Card>
  );
}
