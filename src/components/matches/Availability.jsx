// ─────────────────────────────────────────────────────────────────────────
// Présences pour les matchs "Reste de la saison" : les 3 boutons Présent /
// Absent / Je ne sais pas encore, remplacés une fois qu'on a répondu par un
// rectangle plein (angles droits, couleur pleine, sans contour) affichant
// clairement la réponse du joueur — cliquable pour rouvrir une petite
// fenêtre de changement de réponse, tant que le match n'a pas commencé ET
// (si le joueur est présent/réserve) qu'on n'est pas entré dans le gel avant
// match (voir isLocked dans AvailabilityButtons, qui combine ces deux
// verrous : passé l'un ou l'autre, le rectangle devient un simple affichage,
// non cliquable, avec une petite explication — jamais pour l'admin, qui
// garde toujours la main via ManagePresenceModal) — accompagné de 3
// mini-compteurs (pastille de couleur + chiffre) poussés à droite, avec
// pop-up listant les joueurs par statut. Côté admin : le panneau "qui a
// répondu" à côté de la date (aperçu, non cliquable), ainsi qu'une modale
// "Gérer les présences" permettant à l'admin de modifier sa propre présence
// ou celle de n'importe quel autre joueur (même s'il n'a pas encore répondu,
// et même après le match), avec possibilité de réinitialiser une réponse.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { createPortal } from "react-dom";
import { cn, formatDateFR, formatTimeFR, clubNameOnly, getFirstName } from "../../lib/utils";
import { useNow, getMatchTiming, isEvent } from "../../lib/matchLogic";
import {
  AVAILABILITY_STATUSES,
  RESERVE_STATUS,
  getAvailabilityGroups,
  getSessionAvailability,
  setSessionAvailability,
  resetSessionAvailability,
  autoPlacePresentPlayer,
  isPresenceFrozen,
  getFreeSlotCount,
} from "../../lib/availability";
import {
  getConvocationOverride,
  getAutoOpenDate,
  isConvocationOpen,
  getInvitedPlayerIds,
  setInvitedPlayers,
} from "../../lib/convocation";
import { useAppData } from "../../context/AppContext";
import { logActivity, matchLabel, playerName } from "../../lib/activityLog";
import Icon from "../icons/Icon";
import { Modal } from "../ui";

const STATUS_META = {
  present: { label: "Présent", dot: "bg-emerald-500" },
  absent: { label: "Absent", dot: "bg-rose-500" },
  unknown: { label: "Je ne sais pas encore", dot: "bg-amber-500" },
  // Statut admin uniquement (voir ManagePresenceModal) — un joueur mis
  // volontairement en réserve par l'admin, même si la session n'est pas
  // complète. Violet pour rester bien distinct des 3 statuts que le joueur
  // choisit lui-même.
  [RESERVE_STATUS]: { label: "Présent (réserve)", dot: "bg-violet-500" },
};

// En-têtes de colonne teintés (fond + texte + icône) utilisés dans le
// mini-tableau "Réponses des joueurs" — une colonne par statut, très
// compacte, plus lisible qu'un simple point de couleur.
const STATUS_COLUMN_CLASS = {
  present: "bg-emerald-50 text-emerald-800",
  absent: "bg-rose-50 text-rose-700",
  unknown: "bg-amber-50 text-amber-800",
};
const STATUS_PILL_ICON = {
  present: Icon.Check,
  absent: Icon.X,
  unknown: Icon.Question,
};

// Couleurs pleines (non pastel) utilisées pour le rectangle "ma réponse" —
// mêmes teintes -500 que les états actifs de ManagePresenceModal, pour
// rester cohérent avec le reste de l'app.
const STATUS_SOLID_CLASS = {
  present: "bg-emerald-500 text-white",
  absent: "bg-rose-500 text-white",
  unknown: "bg-amber-500 text-white",
  [RESERVE_STATUS]: "bg-violet-500 text-white",
};

// `reservePlayers` (optionnel, uniquement pour la liste "Présents") : les
// présents au-delà de la capacité de la session (voir getSessionCapacity /
// presentReserve dans lib/availability.js) — affichés à part, tout en bas de
// la liste, sous un sous-titre "Réserve", pour que tout le monde voie
// d'emblée qu'il y a plus de présents que de places, et qui est en attente
// d'un désistement.
//
// Juste sous le titre, un rappel date · heure · club de la session
// (`sessionInfo`) pour savoir d'un coup d'œil de quel match il s'agit.
//
// Bouton "Partager sur WhatsApp" en bas de la fenêtre (`canShare`) :
// disponible pour tous les joueurs (voir `canShareLists` dans
// AvailabilityButtons). La liste est envoyée sous forme
// de TEXTE (titre, date · heure · club, émoji + prénom de chaque joueur, réserve) via un
// lien wa.me : WhatsApp s'ouvre (appli sur mobile, WhatsApp Web sur
// ordinateur) et on choisit simplement le groupe ou la personne. Aucune
// écriture Firestore, aucun coût.
// Une ligne par joueur dans le message WhatsApp : émoji + prénom, sans
// numéro devant.
function formatShareLine(p) {
  return `${p.emoji ? `${p.emoji} ` : ""}${getFirstName(p.name)}`;
}

function buildWhatsAppText({ title, sessionInfo, players, reservePlayers }) {
  const lines = [`*${title}*`];
  if (sessionInfo) lines.push(`📅 ${sessionInfo}`);
  lines.push("");
  if (players.length === 0 && !(reservePlayers && reservePlayers.length)) {
    lines.push("Personne pour l'instant.");
  } else {
    players.forEach((p) => lines.push(formatShareLine(p)));
    if (reservePlayers && reservePlayers.length > 0) {
      lines.push("", "*Réserve*");
      reservePlayers.forEach((p) => lines.push(formatShareLine(p)));
    }
  }
  return lines.join("\n");
}

function PlayerListModal({
  title,
  players,
  reservePlayers,
  capacity,
  sessionInfo,
  canShare = false,
  onClose,
}) {
  const hasReserve = Boolean(reservePlayers && reservePlayers.length > 0);
  const isEmpty = players.length === 0 && !hasReserve;

  const shareOnWhatsApp = () => {
    const text = buildWhatsAppText({ title, sessionInfo, players, reservePlayers });
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  const footer = canShare ? (
    <button
      type="button"
      onClick={shareOnWhatsApp}
      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#25D366] text-white text-sm font-bold hover:brightness-105 active:scale-[0.98] transition-all shadow-[0_8px_20px_-8px_rgba(37,211,102,0.6)]"
    >
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2Z" />
      </svg>
      Partager sur WhatsApp
    </button>
  ) : null;

  return (
    <Modal title={title} onClose={onClose} footer={footer}>
      {sessionInfo && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-900">
          <Icon.Calendar className="w-4 h-4 shrink-0 text-sky-600" />
          <p className="text-xs font-semibold leading-snug min-w-0">
            {sessionInfo}
          </p>
        </div>
      )}
      {hasReserve && (
        <p className="text-xs text-[var(--color-text-dim)] mb-3">
          Cette session compte <strong>{capacity}</strong> place
          {capacity > 1 ? "s" : ""} — au-delà, les présents sont mis en
          réserve en cas de désistement.
        </p>
      )}
      {isEmpty ? (
        <p className="text-sm text-[var(--color-text-faint)] italic py-2">
          Personne pour l'instant.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {players.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[var(--color-surface-2)] text-sm font-medium"
            >
              <span>{p.emoji}</span>
              <span className="truncate">{p.name}</span>
            </div>
          ))}
          {hasReserve && (
            <>
              <p className="mt-2 mb-0.5 px-1 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                Réserve
              </p>
              {reservePlayers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-sm font-medium"
                >
                  <span>{p.emoji}</span>
                  <span className="truncate">{p.name}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

// Petite fenêtre ouverte en cliquant sur le rectangle "ma réponse" — permet
// de choisir directement un nouveau statut (Présent/Absent/Je ne sais pas)
// sans repasser par un état "non répondu" intermédiaire.
function ChangeMyResponseModal({ myStatus, saving, onChoose, onClose }) {
  const statusIcon = {
    present: Icon.Check,
    absent: Icon.X,
    unknown: Icon.Question,
  };

  return (
    <Modal title="Modifier ma présence" onClose={onClose}>
      <p className="text-xs text-[var(--color-text-dim)] mb-3">
        Réponse actuelle : <strong>{STATUS_META[myStatus]?.label || myStatus}</strong>
      </p>
      {myStatus === RESERVE_STATUS && (
        <p className="text-xs text-violet-700 bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-2 mb-3">
          L'administrateur vous a placé en réserve pour cette session. Vous
          pouvez tout de même changer votre réponse ci-dessous.
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        {AVAILABILITY_STATUSES.map((s) => {
          const StatusIcon = statusIcon[s];
          const active = myStatus === s;
          return (
            <button
              key={s}
              type="button"
              disabled={saving}
              onClick={() => onChoose(s)}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-3 rounded-xl border transition-all disabled:opacity-50",
                active
                  ? cn(STATUS_SOLID_CLASS[s], "border-transparent")
                  : "bg-[var(--color-surface-2)] border-[var(--color-border)] hover:border-sky-300"
              )}
            >
              <StatusIcon className="w-4 h-4" />
              <span className="text-[11px] font-bold text-center leading-tight">
                {STATUS_META[s].label}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

// Petite fenêtre de confirmation du bouton "Je prends la place" — affichée à
// un joueur en réserve (présent mais sans place) quand une place se libère
// dans la session (désistement). Prendre la place le fait passer titulaire :
// il sera compté comme participant du match (donc dans la compta), d'où la
// confirmation explicite plutôt qu'un placement automatique.
function ClaimSlotModal({ saving, onConfirm, onClose }) {
  return (
    <Modal title="Prendre la place libre" onClose={onClose}>
      <p className="text-sm text-[var(--color-text-dim)] mb-4 leading-snug">
        Une place s'est libérée pour cette session. En la prenant, vous quittez
        la réserve et passez <strong>titulaire</strong> : vous serez compté
        comme participant du match (et donc dans les frais du terrain).
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="py-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] text-sm font-bold text-[var(--color-text-dim)] hover:border-slate-400 active:scale-[0.98] transition-all disabled:opacity-50"
        >
          Annuler
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onConfirm}
          className="py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold hover:bg-emerald-600 active:scale-[0.98] transition-all disabled:opacity-50"
        >
          {saving ? "Placement…" : "Confirmer"}
        </button>
      </div>
    </Modal>
  );
}

// Fenêtre d'information : le joueur vient de répondre "Présent" mais la
// session est déjà complète. Sa présence est enregistrée, il est en réserve.
export function ReserveNoticeModal({ onClose }) {
  return (
    <Modal title="Terrain complet" onClose={onClose}>
      <p className="text-sm text-[var(--color-text-dim)] mb-4 leading-snug">
        Toutes les places de cette session sont déjà prises. Votre présence
        est bien enregistrée, mais vous êtes placé <strong>en réserve</strong>{" "}
        : si un joueur se désiste, vous pourrez prendre sa place.
      </p>
      <button
        type="button"
        onClick={onClose}
        className="w-full py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold hover:bg-emerald-600 active:scale-[0.98] transition-all"
      >
        OK, compris
      </button>
    </Modal>
  );
}

// Logique de réponse "Présent / Absent / Je ne sais pas" du joueur connecté
// pour une session, partagée entre les boutons de la carte (AvailabilityButtons)
// et le grand bandeau d'alerte de l'onglet Matchs (MyMatchSummary). Les états
// (saving, placing, showReserveNotice) vivent chez l'appelant : ainsi la fenêtre
// "Terrain complet" reste affichée même si le bandeau disparaît juste après
// la réponse.
export function useRespondToSession(sessionMatches) {
  const { connectedPlayer, matches } = useAppData();
  const [saving, setSaving] = useState(false);
  // Fenêtre d'information affichée UNIQUEMENT quand un joueur répond "Présent"
  // alors que la session est déjà complète (il reste présent mais en réserve).
  const [showReserveNotice, setShowReserveNotice] = useState(false);
  // Vrai pendant et juste après une réponse "Présent" : le temps que le
  // placement sur le terrain soit enregistré et reçu, on ne montre pas le
  // bandeau "Une place est libre" (sinon il clignote un instant à tort).
  const [placing, setPlacing] = useState(false);

  const respond = async (status) => {
    setSaving(true);
    if (status === "present") setPlacing(true);
    try {
      await setSessionAvailability(sessionMatches, connectedPlayer.id, status);
      if (status === "present") {
        const result = await autoPlacePresentPlayer(sessionMatches, matches, connectedPlayer);
        // Seul cas où l'on prévient le joueur : la session est complète, il
        // est donc présent mais placé en réserve. Si une place était libre,
        // il est simplement placé, sans aucun message.
        if (result === "full") setShowReserveNotice(true);
      }
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
      if (status === "present") {
        setTimeout(() => setPlacing(false), 2500);
      }
    }
  };

  return { respond, saving, setSaving, placing, showReserveNotice, setShowReserveNotice };
}

// Bouton/compteur RSVP pour le joueur connecté (admin ou non). Avant réponse :
// 3 boutons de choix. Après réponse : un rectangle plein affichant la
// réponse du joueur (cliquable → petite fenêtre de changement) + 3
// mini-compteurs cliquables ouvrant la liste des joueurs correspondants.
//
// Le changement de réponse écrit directement le nouveau statut dans
// Firestore via setSessionAvailability (et non plus un reset complet) : ça
// reste cohérent avec ManagePresenceModal, et — via setSessionAvailability —
// le joueur est aussi retiré de sa place sur le terrain s'il s'y était
// auto-inscrit lui-même (jamais une place attribuée par un admin, toujours
// conservée).
//
// `statusSlot` (optionnel, ajout du 29/11/2026) : élément DOM (en pratique un
// emplacement dans l'en-tête de la carte, voir SessionCard). Si fourni, et que
// le joueur a répondu, la pastille « ma réponse » (Présent / Absent / …) est
// affichée À CET ENDROIT (via un portail React) au lieu de la rangée du bas.
// Pur déplacement visuel : même composant, même état, même clic.
export function AvailabilityButtons({ sessionMatches, statusSlot = null }) {
  const { players, connectedPlayer, perms, matches, presenceWindowDays, presenceLockHours } =
    useAppData();
  const now = useNow();
  const [openList, setOpenList] = useState(null); // "present" | "absent" | "pending" | null
  const [showChangeModal, setShowChangeModal] = useState(false);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const { respond, saving, setSaving, placing, showReserveNotice, setShowReserveNotice } =
    useRespondToSession(sessionMatches);
  // Convocation (voir lib/convocation.js) : tant qu'elle n'est pas ouverte
  // pour cette session (fenêtre automatique pas encore atteinte, ou
  // fermeture forcée par l'admin), un joueur qui n'a pas encore répondu ne
  // voit pas les 3 boutons — voir plus bas. L'admin, lui, garde toujours la
  // main sur sa propre réponse (il contrôle la convocation, il n'a pas à en
  // subir la fermeture) ; un joueur ayant déjà répondu garde sa réponse
  // modifiable quel que soit l'état de la convocation, mais seulement tant
  // que le match n'a pas commencé et, s'il est présent/réserve, tant qu'on
  // n'est pas entré dans le gel avant match — voir isLocked ci-dessous.
  const convocationOpen = isConvocationOpen(sessionMatches, now, presenceWindowDays);

  // Convocation ponctuelle (ajout du 10/10/2026, voir lib/convocation.js →
  // getInvitedPlayerIds) : un joueur — en pratique un joueur occasionnel —
  // que l'admin a convoqué pour CETTE session reçoit les 3 boutons de
  // réponse, même si la fenêtre de convocation n'est pas encore ouverte.
  const isInvited = getInvitedPlayerIds(sessionMatches).has(connectedPlayer.id);

  // Les comptes test (isTest) sont exclus des compteurs/listes Présent·Absent·
  // En attente pour tout le monde SAUF l'admin — même logique que l'écran de
  // connexion (AuthGate) et l'onglet Joueurs (PlayersView).
  const visiblePlayers = perms.seeTestAccounts ? players : players.filter((p) => !p.isTest);

  const {
    availability,
    present,
    presentTitulaires,
    presentReserve,
    capacity,
    absent,
    pending,
  } = getAvailabilityGroups(sessionMatches, visiblePlayers);
  const myStatus = availability[connectedPlayer.id];
  const hasAnswered = Boolean(myStatus);
  const isSelfPlaced = (sessionMatches || []).some((m) =>
    (m.participants || []).some(
      (p) => p.playerId === connectedPlayer.id && p.selfJoined === true
    )
  );

  // Verrouillage post-match (hors admin) : une fois le match commencé, un
  // joueur ne peut plus changer sa réponse — sinon il pourrait, par ex.,
  // basculer sur "absent" après avoir joué et se retirer ainsi de
  // `participants` (voir dropSelfJoinedSlot dans lib/availability.js), ce
  // qui fausserait la compta (qui se base sur les participants du match) et
  // les stats. Un match reporté "à une date inconnue" (statut "tbd") n'est
  // jamais verrouillé ici puisqu'on ne sait pas s'il a eu lieu.
  const sessionTiming = getMatchTiming(sessionMatches?.[0] || {}, now);
  const isPostMatchLocked =
    !perms.editPastPresences && (sessionTiming === "ongoing" || sessionTiming === "finished");

  // Gel de présence avant match (ajouté le 19/09/2026, voir constants.js →
  // DEFAULT_PRESENCE_LOCK_HOURS, réglable depuis Administration) : à moins de
  // `presenceLockHours` heures du match, un joueur déclaré "présent" ou
  // "réserve" (RESERVE_STATUS) ne peut plus revenir en arrière lui-même —
  // objectif : empêcher les désistements "faciles" de dernière minute qui
  // dissuadaient les joueurs de se déclarer présents dès qu'ils risquaient de
  // finir en réserve. Ne s'applique volontairement PAS à un joueur
  // absent/incertain qui changerait d'avis pour devenir présent — arriver
  // tardivement ne pose de problème à personne. L'admin garde, lui, un accès
  // total et immédiat via ManagePresenceModal, à tout moment.
  const isPreMatchFrozen =
    !perms.ignorePresenceRules &&
    (myStatus === "present" || myStatus === RESERVE_STATUS) &&
    isPresenceFrozen(sessionMatches?.[0], now, presenceLockHours);

  const isLocked = isPostMatchLocked || isPreMatchFrozen;

  // Rappel "date · heure · club" affiché sous le titre des listes de joueurs
  // (Présents / Absents / En attente). Plusieurs clubs possibles si les
  // terrains de la session sont répartis sur plusieurs sites.
  const firstMatch = sessionMatches?.[0] || {};
  const event = isEvent(firstMatch);
  const sessionClubs = [
    ...new Set((sessionMatches || []).map((m) => clubNameOnly(m.location)).filter(Boolean)),
  ];
  const sessionInfo = [
    firstMatch.title,
    formatDateFR(firstMatch.date),
    formatTimeFR(firstMatch.time),
    sessionClubs.join(" / "),
  ]
    .filter(Boolean)
    .join(" · ");

  // Bouton "Partager sur WhatsApp" des listes de joueurs : ouvert à tous
  // les joueurs connectés (simple partage de texte, aucune donnée modifiée).
  const canShareLists = true;
  const lockMessage = isPostMatchLocked
    ? event
      ? "L'événement a commencé — votre présence n'est plus modifiable. Contactez l'administrateur si besoin."
      : "Le match a commencé — votre présence n'est plus modifiable. Contactez l'administrateur si besoin."
    : isPreMatchFrozen
    ? `Trop proche du match (moins de ${presenceLockHours}h) pour changer seul votre présence — prévenez l'équipe sur WhatsApp, ou contactez l'administrateur.`
    : "";

  // Bouton "Je prends la place" (ajouté le 20/09/2026) : un joueur en réserve
  // "automatique" — déclaré présent ("present") mais sans place sur un terrain
  // parce que la session était complète — voit un bandeau dès qu'une place se
  // libère (désistement d'un titulaire), et peut la prendre lui-même.
  // Conditions, toutes requises :
  // - statut "present" uniquement : la réserve mise volontairement par
  //   l'admin (RESERVE_STATUS) reste une décision de l'admin, pas de bouton ;
  // - pas déjà placé sur un terrain de la session, ni engagé ailleurs le
  //   même jour (même garde que autoPlacePresentPlayer) ;
  // - au moins une place réellement libre dans la session ;
  // - match pas encore commencé ("upcoming") ; le gel de présence avant match
  //   ne s'applique volontairement pas ici : il empêche de se DÉSISTER tard,
  //   pas de combler une place libre à la dernière minute ;
  // - pas un joueur occasionnel (c'est l'admin qui gère sa présence), sauf
  //   s'il a été convoqué par l'admin pour cette session (isInvited).
  // Premier arrivé, premier servi : si deux joueurs cliquent en même temps
  // pour une seule place, la transaction de autoPlacePresentPlayer n'en
  // place qu'un — l'autre reçoit un message "place déjà prise".
  const firstSessionMatch = sessionMatches?.[0];
  const isPlacedInSession = (sessionMatches || []).some((m) =>
    (m.participants || []).some((p) => p.playerId === connectedPlayer.id)
  );
  const sessionIdSet = new Set((sessionMatches || []).map((m) => m.id));
  const isEngagedElsewhereToday =
    Boolean(firstSessionMatch) &&
    (matches || []).some(
      (m) =>
        !sessionIdSet.has(m.id) &&
        m.date === firstSessionMatch.date &&
        (m.participants || []).some((p) => p.playerId === connectedPlayer.id)
    );
  const canClaimSlot =
    !event &&
    myStatus === "present" &&
    (!connectedPlayer.isOccasional || isInvited) &&
    sessionTiming === "upcoming" &&
    !isPlacedInSession &&
    !isEngagedElsewhereToday &&
    !placing &&
    getFreeSlotCount(sessionMatches) > 0;

  const claimSlot = async () => {
    setSaving(true);
    try {
      const result = await autoPlacePresentPlayer(sessionMatches, matches, connectedPlayer);
      setShowClaimModal(false);
      if (result === "full") {
        alert("Trop tard : la place vient d'être prise par un autre joueur. Vous restez en réserve.");
      } else if (result === "elsewhere") {
        alert("Vous êtes déjà inscrit sur un autre match le même jour, impossible de prendre cette place.");
      } else if (result === "error") {
        alert("Impossible de vous placer pour l'instant. Réessayez dans un instant ou contactez le coach ou l'administrateur.");
      }
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  const chooseNewStatus = async (status) => {
    if (status === myStatus) {
      setShowChangeModal(false);
      return;
    }
    if (
      status !== "present" &&
      isSelfPlaced &&
      !window.confirm(
        "Vous êtes actuellement placé sur le terrain — changer votre réponse vous en retirera. Continuer ?"
      )
    ) {
      return;
    }
    await respond(status);
    setShowChangeModal(false);
  };

  if (hasAnswered) {
    const myMeta = STATUS_META[myStatus];
    const movePill = Boolean(statusSlot);
    const pillSize = movePill
      ? "px-3 py-1 rounded-full text-[10px] truncate max-w-[10rem]"
      : "flex-1 px-3 py-2.5 text-xs";
    const statusPill = isLocked ? (
      <div
        title={lockMessage}
        className={cn(
          "flex items-center justify-center font-extrabold uppercase tracking-wide cursor-default",
          pillSize,
          STATUS_SOLID_CLASS[myStatus]
        )}
      >
        {myMeta?.label || myStatus}
      </div>
    ) : (
      <button
        type="button"
        disabled={saving}
        onClick={() => setShowChangeModal(true)}
        className={cn(
          "flex items-center justify-center font-extrabold uppercase tracking-wide active:scale-[0.98] transition-transform disabled:opacity-50",
          pillSize,
          STATUS_SOLID_CLASS[myStatus]
        )}
      >
        {myMeta?.label || myStatus}
      </button>
    );
    return (
      <div>
        {movePill && createPortal(statusPill, statusSlot)}
        <div className="flex items-stretch gap-2">
          {!movePill && statusPill}

          {/* Compteurs : un seul bandeau blanc (et non 3 tuiles colorées) avec de
              simples points de couleur, pour ne plus ressembler aux 3 boutons de
              réponse d'avant réponse. La carte entière, elle, est teintée dans la
              couleur de la réponse (voir useAnsweredCardClass dans SessionCard). */}
          <div
            className={cn(
              "grid grid-cols-3 rounded-xl bg-white py-2 px-1",
              movePill ? "flex-1 min-w-0" : "shrink-0"
            )}
          >
            {[
              { key: "present", n: present.length, label: "présents", dot: "bg-emerald-500" },
              { key: "absent", n: absent.length, label: "absents", dot: "bg-rose-500" },
              { key: "pending", n: pending.length, label: "en attente", dot: "bg-amber-500" },
            ].map(({ key, n, label, dot }) => (
              <button
                key={key}
                type="button"
                onClick={() => setOpenList(key)}
                className="min-w-0 px-2 text-center border-l first:border-l-0 border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
              >
                <span className="inline-flex items-center gap-1.5 text-[15px] font-extrabold pm-mono leading-none text-[var(--color-text)]">
                  <span className={cn("w-2 h-2 rounded-full", dot)} />
                  {n}
                </span>
                <span className="block text-[10px] font-medium text-[var(--color-text-dim)] leading-tight mt-1 whitespace-nowrap">
                  {label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {canClaimSlot && (
          <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5">
            <p className="flex-1 text-xs font-semibold text-emerald-900 leading-snug">
              Une place est libre — vous êtes en réserve, elle est pour vous si
              vous êtes dispo !
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => setShowClaimModal(true)}
              className="shrink-0 px-3 py-2 rounded-lg bg-emerald-500 text-white text-xs font-extrabold uppercase tracking-wide hover:bg-emerald-600 active:scale-[0.98] transition-all disabled:opacity-50"
            >
              Je prends la place
            </button>
          </div>
        )}

        {isLocked && (
          <p className="text-[10px] text-[var(--color-text-faint)] mt-1.5 leading-snug">
            {lockMessage}
          </p>
        )}

        {openList && (
          <PlayerListModal
            title={
              openList === "present"
                ? "Joueurs présents"
                : openList === "absent"
                ? "Joueurs absents"
                : "En attente de réponse"
            }
            players={
              openList === "present"
                ? presentTitulaires
                : openList === "absent"
                ? absent
                : pending
            }
            reservePlayers={openList === "present" ? presentReserve : undefined}
            capacity={capacity}
            sessionInfo={sessionInfo}
            canShare={canShareLists}
            onClose={() => setOpenList(null)}
          />
        )}

        {showClaimModal && canClaimSlot && (
          <ClaimSlotModal
            saving={saving}
            onConfirm={claimSlot}
            onClose={() => setShowClaimModal(false)}
          />
        )}

        {showReserveNotice && (
          <ReserveNoticeModal onClose={() => setShowReserveNotice(false)} />
        )}

        {showChangeModal && !isLocked && (
          <ChangeMyResponseModal
            myStatus={myStatus}
            saving={saving}
            onChoose={chooseNewStatus}
            onClose={() => setShowChangeModal(false)}
          />
        )}
      </div>
    );
  }

  // Joueur occasionnel pas encore "activé" pour CETTE session (aucune
  // réponse — présent/absent/incertain — n'a jamais été donnée pour lui) :
  // pas de boutons, c'est l'admin qui répond à sa place (voir
  // ManagePresenceModal). Dès que l'admin répond une fois pour lui sur
  // cette session, `hasAnswered` devient vrai et il retrouve exactement le
  // même bloc (rectangle + compteurs, cliquable) que n'importe quel joueur —
  // rien d'autre à faire ici.
  //
  // Ajout du 10/10/2026 : si l'admin l'a CONVOQUÉ pour cette session
  // (isInvited), il reçoit directement les 3 boutons de réponse (bloc tout en
  // bas), sans attendre que l'admin réponde à sa place.
  if (connectedPlayer.isOccasional && !isInvited) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-3 text-center">
        <p className="text-[11px] font-semibold text-[var(--color-text-dim)]">
          En tant que joueur occasionnel, c'est l'administrateur qui indique
          votre présence pour {event ? "cet événement" : "ce match"}.
        </p>
      </div>
    );
  }

  // Convocation pas encore ouverte pour cette session (voir
  // lib/convocation.js) : pas de boutons pour un joueur qui n'a pas encore
  // répondu — seul l'admin garde la main (via "Gérer les présences") pour
  // répondre à sa place si besoin avant l'ouverture.
  if (!perms.ignorePresenceRules && !convocationOpen && !isInvited) {
    const forcedClosed = getConvocationOverride(sessionMatches) === "closed";
    const autoOpenDate = forcedClosed
      ? null
      : getAutoOpenDate(sessionMatches, presenceWindowDays);
    return (
      <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-3 text-center">
        <Icon.Calendar className="w-4 h-4 mx-auto mb-1 text-[var(--color-text-faint)]" />
        <p className="text-[11px] font-semibold text-[var(--color-text-dim)]">
          {forcedClosed || !autoOpenDate
            ? "La convocation pour ce match n'est pas encore ouverte."
            : `La convocation ouvrira automatiquement le ${formatDateFR(autoOpenDate)}.`}
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-2">
      <button
        type="button"
        disabled={saving}
        onClick={() => respond("present")}
        className="flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-800 hover:bg-emerald-200 active:scale-[0.98] transition-all disabled:opacity-50"
      >
        <Icon.Check className="w-4 h-4" />
        <span className="text-[11px] font-bold">Présent</span>
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => respond("absent")}
        className="flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl bg-rose-100 border border-rose-300 text-rose-700 hover:bg-rose-200 active:scale-[0.98] transition-all disabled:opacity-50"
      >
        <Icon.X className="w-4 h-4" />
        <span className="text-[11px] font-bold">Absent</span>
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => respond("unknown")}
        className="flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 hover:bg-amber-200 active:scale-[0.98] transition-all disabled:opacity-50"
      >
        <Icon.Question className="w-4 h-4" />
        <span className="text-[11px] font-bold text-center leading-tight">Je ne sais pas</span>
      </button>
    </div>
  );
}

// Panneau admin "qui a répondu" — mini-tableau (non cliquable) à 3 colonnes
// Présents / Incertains / Absents, chaque en-tête teinté avec sa petite
// icône de statut (✓ / ? / ✕), pour rester lisible d'un coup d'œil tout en
// restant très compact. Le nom d'un joueur déjà placé sur une place de
// terrain (voir CourtPanel → PickPlayerModal) est mis en gras, pour repérer
// immédiatement qui, parmi les présents, reste encore à placer. Le
// placement lui-même se fait uniquement en touchant une place.
const RESPONSE_COLUMNS = [
  { key: "present", label: "Présents" },
  { key: "unknown", label: "Incertains" },
  { key: "absent", label: "Absents" },
];

export function RespondedPlayersPanel({ sessionMatches }) {
  const { players } = useAppData();
  const { responded } = getAvailabilityGroups(sessionMatches, players);

  if (responded.length === 0) {
    return (
      <p className="text-xs text-[var(--color-text-faint)] italic mb-3">
        Aucune réponse de présence pour l'instant.
      </p>
    );
  }

  // Joueurs déjà assignés à une place sur l'un des terrains de la session
  // (peu importe le terrain ou l'équipe) — pour les distinguer en gras.
  const placedPlayerIds = new Set();
  (sessionMatches || []).forEach((m) => {
    (m.participants || []).forEach((p) => placedPlayerIds.add(p.playerId));
  });

  // Un tableau par colonne de statut, joueurs triés alphabétiquement dans
  // chacune. Le statut admin "reserve" (voir RESERVE_STATUS) rejoint la
  // colonne Présents — on garde juste un marqueur `isReserve` pour l'afficher
  // en violet, distinct des présents "normaux".
  const byStatus = { present: [], unknown: [], absent: [] };
  responded
    .slice()
    .sort((a, b) => a.player.name.localeCompare(b.player.name))
    .forEach(({ player, status }) => {
      const isReserve = status === RESERVE_STATUS;
      const column = isReserve ? "present" : status;
      (byStatus[column] || byStatus.unknown).push({ player, isReserve });
    });

  return (
    <div className="mb-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--color-text-faint)] mb-1.5">
        Réponses des joueurs
      </p>
      <div className="rounded-xl border border-[var(--color-border)] overflow-hidden">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr>
              {RESPONSE_COLUMNS.map(({ key, label }) => {
                const StatusIcon = STATUS_PILL_ICON[key];
                return (
                  <th
                    key={key}
                    className={cn(
                      "w-1/3 px-1.5 py-1 text-left border-b border-[var(--color-border)]",
                      STATUS_COLUMN_CLASS[key]
                    )}
                  >
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide">
                      <StatusIcon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{label}</span>
                      <span className="font-normal normal-case opacity-70 shrink-0">
                        {byStatus[key].length}
                      </span>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr>
              {RESPONSE_COLUMNS.map(({ key }, i) => (
                <td
                  key={key}
                  className={cn(
                    "w-1/3 align-top px-1.5 py-1.5",
                    i < RESPONSE_COLUMNS.length - 1 && "border-r border-[var(--color-border)]"
                  )}
                >
                  {byStatus[key].length === 0 ? (
                    <span className="text-[10px] text-[var(--color-text-faint)] italic">—</span>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {byStatus[key].map(({ player, isReserve }) => {
                        const isPlaced = placedPlayerIds.has(player.id);
                        return (
                          <span
                            key={player.id}
                            title={
                              isReserve
                                ? "Mis en réserve par l'admin"
                                : isPlaced
                                ? "Déjà placé sur le terrain"
                                : undefined
                            }
                            className={cn(
                              "text-xs truncate",
                              isReserve
                                ? "font-semibold text-violet-700"
                                : isPlaced
                                ? "font-bold"
                                : "font-normal"
                            )}
                          >
                            {getFirstName(player.name)}
                            {isReserve && " (rés.)"}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Choix proposés à l'admin dans ManagePresenceModal — les 3 statuts normaux
// (AVAILABILITY_STATUSES) plus le statut "reserve" admin uniquement (voir
// RESERVE_STATUS dans lib/availability.js) : présent mais volontairement mis
// en réserve, même si la session n'est pas complète. Jamais proposé au joueur
// lui-même — ni dans AvailabilityButtons, ni dans ChangeMyResponseModal, qui
// utilisent tous les deux AVAILABILITY_STATUSES directement.
const ADMIN_STATUS_BUTTONS = [...AVAILABILITY_STATUSES, RESERVE_STATUS];

// Libellés courts (tiennent sur une ligne de téléphone) et couleurs des
// choix de la modale admin.
const ADMIN_CHOICE = {
  present: {
    label: "Présent",
    icon: Icon.Check,
    solid: "bg-emerald-500 border-emerald-500 text-white",
    soft: "bg-emerald-50 border-emerald-200 text-emerald-700",
    dot: "bg-emerald-500",
  },
  absent: {
    label: "Absent",
    icon: Icon.X,
    solid: "bg-rose-500 border-rose-500 text-white",
    soft: "bg-rose-50 border-rose-200 text-rose-700",
    dot: "bg-rose-500",
  },
  unknown: {
    label: "Pas sûr",
    icon: Icon.Question,
    solid: "bg-amber-500 border-amber-500 text-white",
    soft: "bg-amber-50 border-amber-200 text-amber-800",
    dot: "bg-amber-500",
  },
  [RESERVE_STATUS]: {
    label: "Réserve",
    icon: Icon.Users,
    solid: "bg-violet-500 border-violet-500 text-white",
    soft: "bg-violet-50 border-violet-200 text-violet-700",
    dot: "bg-violet-500",
  },
};

// "Adrien Wouters" → "Adrien W." (affichage compact sur téléphone). Si deux
// joueurs du club tombent sur le même nom court, on garde leur nom complet.
function shortPlayerName(name) {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2) return parts[0] || "?";
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

// Modale admin "Gérer les présences" — TOUS les joueurs du club pour cette
// session (qu'ils aient déjà répondu ou non). Chaque ligne affiche l'emoji,
// le nom court du joueur (nom complet sur ordinateur) et UNE seule pastille
// avec sa réponse actuelle. Un appui sur cette pastille ouvre, juste sous la
// ligne, les 5 choix avec leur libellé : Présent / Absent / Pas sûr /
// Réserve (présent mais volontairement non placé) / Effacer (réinitialise la
// réponse, le joueur devra rechoisir lui-même). Une seule ligne ouverte à la
// fois. Permet à l'administrateur de modifier sa propre présence ou celle de
// n'importe quel autre joueur. Aucune lecture/écriture Firebase en plus.
export function ManagePresenceModal({ sessionMatches, onClose }) {
  const { players, matches } = useAppData();
  // Un événement n'a pas de places limitées : pas de choix « Réserve ».
  const event = isEvent(sessionMatches[0]);
  const statusButtons = event ? AVAILABILITY_STATUSES : ADMIN_STATUS_BUTTONS;
  const [savingId, setSavingId] = useState(null);
  const [openId, setOpenId] = useState(null);

  const { availability } = getAvailabilityGroups(sessionMatches, players);
  const invitedIds = getInvitedPlayerIds(sessionMatches);

  const sortedPlayers = [...players].sort((a, b) => a.name.localeCompare(b.name));

  // Noms courts, avec repli sur le nom complet en cas de doublon.
  const shortCount = {};
  sortedPlayers.forEach((p) => {
    const s = shortPlayerName(p.name);
    shortCount[s] = (shortCount[s] || 0) + 1;
  });
  const displayShort = (p) => {
    const s = shortPlayerName(p.name);
    return shortCount[s] > 1 ? p.name : s;
  };

  // Petit récapitulatif en haut de la fenêtre.
  const counts = { present: 0, [RESERVE_STATUS]: 0, unknown: 0, absent: 0, none: 0 };
  sortedPlayers.forEach((p) => {
    const s = availability[p.id];
    if (s && counts[s] !== undefined) counts[s] += 1;
    else counts.none += 1;
  });

  // Le placement automatique (autoPlacePresentPlayer) ne se déclenche que
  // pour le statut "present" — jamais pour "reserve" : c'est précisément ce
  // qui permet à l'admin de mettre quelqu'un en réserve alors qu'il reste
  // des places libres, sans qu'il se retrouve auto-placé dans la foulée.
  const setStatus = async (playerId, status) => {
    setSavingId(playerId);
    setOpenId(null);
    try {
      await setSessionAvailability(sessionMatches, playerId, status);
      // Journal (étape 4 des rôles) : présence modifiée par quelqu'un
      // d'autre que le joueur lui-même.
      const STATUS_LABELS = { present: "présent", absent: "absent", unknown: "ne sait pas encore", [RESERVE_STATUS]: "en réserve" };
      logActivity(
        "presence",
        `${playerName(players, playerId)} mis « ${STATUS_LABELS[status] || status} » — ${matchLabel(sessionMatches[0])}`
      );
      if (status === "present") {
        const player = players.find((p) => p.id === playerId);
        if (player) await autoPlacePresentPlayer(sessionMatches, matches, player);
      }
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSavingId(null);
    }
  };

  // Réinitialise la réponse d'un joueur — il redevient "en attente" et devra
  // rechoisir lui-même (utile si un joueur s'est trompé de bouton).
  const resetStatus = async (playerId) => {
    setSavingId(playerId);
    setOpenId(null);
    try {
      await resetSessionAvailability(sessionMatches, playerId);
      logActivity(
        "presence",
        `Réponse de ${playerName(players, playerId)} effacée (redevient « en attente ») — ${matchLabel(sessionMatches[0])}`
      );
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSavingId(null);
    }
  };

  const summary = [
    { key: "present", n: counts.present },
    !event && { key: RESERVE_STATUS, n: counts[RESERVE_STATUS] },
    { key: "unknown", n: counts.unknown },
    { key: "absent", n: counts.absent },
  ].filter(Boolean);

  return (
    <Modal title="Gérer les présences" onClose={onClose} wide>
      <p className="text-xs text-[var(--color-text-dim)]">
        Touchez la réponse d'un joueur pour la modifier.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {summary.map(({ key, n }) => (
          <span
            key={key}
            className={cn(
              "inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-1 rounded-full border",
              ADMIN_CHOICE[key].soft
            )}
          >
            <span className={cn("w-1.5 h-1.5 rounded-full", ADMIN_CHOICE[key].dot)} />
            {ADMIN_CHOICE[key].label} {n}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-1 rounded-full border bg-white border-[var(--color-border)] text-[var(--color-text-faint)]">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
          Sans réponse {counts.none}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        {sortedPlayers.length === 0 ? (
          <p className="text-xs text-[var(--color-text-faint)] italic py-2">
            Aucun joueur.
          </p>
        ) : (
          sortedPlayers.map((p) => {
            const status = availability[p.id];
            const meta = status ? ADMIN_CHOICE[status] : null;
            const busy = savingId === p.id;
            const open = openId === p.id;
            const invited = p.isOccasional && invitedIds.has(p.id) && !status;
            const StatusIcon = meta?.icon;
            return (
              <div
                key={p.id}
                className={cn(
                  "rounded-2xl border bg-white/90 transition-all",
                  open
                    ? "border-[var(--color-blue)]/40 shadow-md"
                    : "border-[var(--color-border)]"
                )}
              >
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setOpenId(open ? null : p.id)}
                  className="w-full flex items-center gap-2 pl-3 pr-2 py-2 text-left disabled:opacity-50"
                >
                  <span className="text-lg leading-none shrink-0">{p.emoji}</span>
                  <span className="flex-1 min-w-0 text-sm font-semibold text-[var(--color-text)]">
                    <span className="sm:hidden">{displayShort(p)}</span>
                    <span className="hidden sm:inline">{p.name}</span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 inline-flex items-center gap-1 h-8 pl-2.5 pr-2 rounded-full border text-xs font-semibold",
                      meta
                        ? meta.solid
                        : invited
                        ? "bg-sky-50 border-sky-200 text-sky-700"
                        : "bg-white border-dashed border-slate-300 text-[var(--color-text-faint)]"
                    )}
                  >
                    {busy ? (
                      <Icon.Ball className="w-3.5 h-3.5 pm-pulse" />
                    ) : (
                      StatusIcon && <StatusIcon className="w-3.5 h-3.5" />
                    )}
                    {meta ? meta.label : invited ? "Convoqué" : "À définir"}
                    <Icon.Chevron
                      className={cn(
                        "w-3.5 h-3.5 opacity-70 transition-transform",
                        open ? "-rotate-90" : "rotate-90"
                      )}
                    />
                  </span>
                </button>

                {open && (
                  <div className={cn("px-2 pb-2 pt-1 grid gap-1.5 pm-fade", event ? "grid-cols-4" : "grid-cols-5")}>
                    {statusButtons.map((s) => {
                      const c = ADMIN_CHOICE[s];
                      const ChoiceIcon = c.icon;
                      const active = status === s;
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setStatus(p.id, s)}
                          className={cn(
                            "flex flex-col items-center justify-center gap-1 py-2 rounded-xl border text-[11px] font-semibold transition-all active:scale-95",
                            active ? c.solid : c.soft
                          )}
                        >
                          <ChoiceIcon className="w-4 h-4" />
                          {c.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={!status}
                      onClick={() => resetStatus(p.id)}
                      title="Le joueur devra rechoisir lui-même"
                      className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl border border-[var(--color-border)] bg-white text-[11px] font-semibold text-slate-600 transition-all active:scale-95 disabled:opacity-30"
                    >
                      <Icon.Refresh className="w-4 h-4" />
                      Effacer
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <p className="text-[11px] text-[var(--color-text-faint)] leading-snug pt-1">
        {!event && (
          <>
            <b>Réserve</b> : présent, mais volontairement laissé hors terrain
            même s'il reste de la place.{" "}
          </>
        )}
        <b>Effacer</b> : le joueur devra rechoisir
        lui-même.
      </p>
    </Modal>
  );
}

// Modale admin "Convoquer un joueur occasionnel" (ajout du 10/10/2026) — liste
// les joueurs occasionnels du club et permet de convoquer (ou de retirer la
// convocation d') chacun pour CETTE session uniquement. Un joueur convoqué voit
// alors les 3 boutons Présent / Absent / Je ne sais pas pour ce match (même
// hors fenêtre de convocation), apparaît "en attente" tant qu'il n'a pas
// répondu et reçoit le rappel de présence. Voir lib/convocation.js. Un joueur
// qui a déjà une réponse pour la session n'a plus besoin d'être convoqué : sa
// réponse est simplement rappelée, sans bouton. Retirer une convocation ne
// supprime jamais une réponse déjà donnée.
export function InvitePlayersModal({ sessionMatches, onClose }) {
  const { players } = useAppData();
  const [savingId, setSavingId] = useState(null);

  const invitedIds = getInvitedPlayerIds(sessionMatches);
  const availability = getSessionAvailability(sessionMatches);
  const occasionalPlayers = players
    .filter((p) => p.isOccasional)
    .sort((a, b) => a.name.localeCompare(b.name));

  const toggleInvite = async (playerId) => {
    setSavingId(playerId);
    try {
      const next = new Set(invitedIds);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      await setInvitedPlayers(sessionMatches, [...next]);
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Modal title="Convoquer un joueur occasionnel" onClose={onClose}>
      <p className="text-xs text-[var(--color-text-dim)] mb-3">
        Un joueur convoqué peut répondre Présent / Absent / Je ne sais pas{" "}
        {isEvent(sessionMatches[0])
          ? "à cet événement uniquement."
          : "à ce match uniquement, même si la convocation n'est pas encore ouverte."}{" "}
        Il apparaît « en attente » tant qu'il n'a pas répondu.
      </p>

      {occasionalPlayers.length === 0 ? (
        <p className="text-xs text-[var(--color-text-faint)] italic py-2">
          Aucun joueur occasionnel pour l'instant. Pour en créer un : onglet
          Équipe → modifier le joueur → case « Joueur occasionnel ».
        </p>
      ) : (
        <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pm-scroll-visible pr-1">
          {occasionalPlayers.map((p) => {
            const status = availability[p.id];
            const invited = invitedIds.has(p.id);
            const busy = savingId === p.id;
            return (
              <div
                key={p.id}
                className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)]"
              >
                <span className="flex-1 min-w-0 truncate text-sm font-medium">
                  {p.emoji} {p.name}
                </span>
                {status ? (
                  <span className="shrink-0 text-[11px] font-semibold text-[var(--color-text-dim)]">
                    A répondu : {STATUS_META[status]?.label || status}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => toggleInvite(p.id)}
                    className={cn(
                      "shrink-0 px-3 py-1.5 rounded-full text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-50",
                      invited
                        ? "bg-white border border-sky-300 text-sky-700 hover:bg-sky-50"
                        : "bg-sky-500 text-white hover:bg-sky-600"
                    )}
                  >
                    {busy ? "…" : invited ? "Convoqué · Retirer" : "Convoquer"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
