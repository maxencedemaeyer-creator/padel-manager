// ─────────────────────────────────────────────────────────────────────────
// Bandeau personnel en tête de l'onglet Matchs : rappel de présence si le
// joueur n'a pas encore répondu pour les 2 prochaines sessions, prochain
// match où il va effectivement jouer, rappel de paiement, accroche
// motivante (série/classement). Les messages sont cumulatifs : plusieurs
// peuvent s'afficher en même temps, l'un sous l'autre.
// ─────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from "react";
import { clubNameOnly, formatDateFR, formatTimeFR, getFirstName } from "../../lib/utils";
import {
  daysUntilMatch,
  getMatchStart,
  getMatchTiming,
  groupMatchesBySession,
  hasPresence,
  isPlayerMatchCreditor,
} from "../../lib/matchLogic";
import { getSessionAvailability } from "../../lib/availability";
import { isConvocationOpen, getInvitedPlayerIds } from "../../lib/convocation";
import { computePlayerStats } from "../../lib/stats";
import { findRecentMvpWin } from "../../lib/mvp";
import { useAppData } from "../../context/AppContext";
import Icon from "../icons/Icon";
import { AdminAlertsBell } from "../layout/Header";
import { useRespondToSession, ReserveNoticeModal } from "./Availability";

// Mêmes valeurs que dans MatchesView pour repérer "les 2 prochains matchs"
// exactement comme la liste "Prochains matchs" affichée juste en dessous
// (les 2 prochaines dates, dans un horizon de 15 jours).
const UPCOMING_WINDOW_DAYS = 15;
const UPCOMING_SESSIONS_COUNT = 2;

// "Club VG — Terrain 2" → "Club VG (T2)" : version courte pour que la phrase
// "Vous jouez ..." tienne sur une seule ligne dans le bandeau "Bonjour".
function shortCourt(location) {
  if (!location) return location;
  const m = location.match(/^(.*?)\s*[-—]\s*Terrain\s*(\d+)\s*$/i);
  if (!m) return location;
  return m[1] ? `${m[1].trim()} (T${m[2]})` : `T${m[2]}`;
}

export function MyMatchSummary({ now }) {
  const { connectedPlayer, players, matches, events, perms, presenceWindowDays, setView } = useAppData();
  // (19/09/2026) Le lien "Voir mon ranking →" a été retiré de ce bandeau :
  // pour consulter son ranking, le joueur passe par l'onglet "Mon profil".

  // Matchs "à une date inconnue" (voir MatchSettingsModals.jsx → "Reporter
  // à une date inconnue") que CE joueur a le droit de gérer — admin, ou
  // créancier du match concerné (voir isPlayerMatchCreditor). Sert
  // uniquement à afficher le petit bouton d'alerte ci-dessous : pour tout
  // autre joueur, ce tableau reste vide et aucun bouton n'apparaît (voir
  // MatchesView.jsx, section "Matchs à reprogrammer", où ces mêmes matchs
  // sont affichés en détail — visibilité identique, calculée pareil).
  const tbdMatchesToHandle = matches.filter(
    (m) => m.dateTBD && (perms.manageTBDMatches || isPlayerMatchCreditor(m, matches, players, connectedPlayer.id))
  );
  const scrollToReprogramSection = () => {
    document
      .getElementById("matchs-a-reprogrammer")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Jeu "Homme du match" (Game Center) — le joueur élu voit apparaître un
  // message de félicitations ici, dès la publication des résultats et
  // jusqu'à MVP_BADGE_WINDOW_DAYS jours après (voir lib/mvp.js).
  const [mvpWinMatch, setMvpWinMatch] = useState(null);
  useEffect(() => {
    let cancelled = false;
    findRecentMvpWin(matches, connectedPlayer.id, now).then((match) => {
      if (!cancelled) setMvpWinMatch(match);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches, connectedPlayer.id]);

  // Ajout du 03/09/2026 : comme dans MatchesView.jsx, on exclut d'abord les
  // matchs reportés "à une date inconnue" (dateTBD) — leur ancienne date,
  // gardée en base à titre indicatif mais jamais mise à jour, ne doit jamais
  // servir à les considérer "à venir" ici. Sans ce filtre, un match TBD resté
  // bloqué dans le passé faussait le rappel de présence ci-dessous : personne
  // n'a jamais pu répondre pour une session qui, en réalité, n'existe plus.
  const datedMatches = matches.filter((m) => !m.dateTBD);
  const notFinished = datedMatches.filter((m) => getMatchTiming(m, now) !== "finished");

  // "Vous jouez" : la première session à venir (même dans plusieurs mois,
  // pas de limite de fenêtre ici) où le joueur va effectivement jouer — soit
  // qu'il ait déjà une place composée sur un terrain, soit qu'il ait répondu
  // "présent" à sa disponibilité (il jouera alors d'office, même si l'admin
  // n'a pas encore publié la composition — un joueur peut très bien être
  // "présent" à un match dans 2 mois tout en étant absent aux 2 prochains).
  //
  // Tant que la composition n'est pas faite, on ne connaît pas encore SON
  // terrain précis (juste "présent" ne dit pas sur quel terrain il jouera
  // s'il y en a plusieurs ce jour-là) : on affiche alors seulement le nom du
  // club, jamais un numéro de terrain au hasard. Dès qu'il a une place
  // précise (participants), on affiche son terrain exact.
  const upcomingSessions = groupMatchesBySession(notFinished).sort(
    (a, b) => getMatchStart(a[0]) - getMatchStart(b[0])
  );
  let myUpcoming = null;
  for (const session of upcomingSessions) {
    const myMatch = session.find((m) =>
      (m.participants || []).some((p) => p.playerId === connectedPlayer.id)
    );
    if (myMatch) {
      myUpcoming = { date: myMatch.date, time: myMatch.time, location: shortCourt(myMatch.location) };
      break;
    }
    if (getSessionAvailability(session)[connectedPlayer.id] === "present") {
      const clubs = [...new Set(session.map((m) => clubNameOnly(m.location)).filter(Boolean))];
      myUpcoming = {
        date: session[0].date,
        time: session[0].time,
        location: clubs.join(" · ") || null,
      };
      break;
    }
  }

  // Rappel de présence : sur les 2 prochaines dates de match (même fenêtre
  // que "Prochains matchs" ci-dessous), le joueur a-t-il déjà donné une
  // réponse ? Présent, absent, ou même "je ne sais pas encore" comptent
  // tous les 3 comme "répondu" — seule l'absence totale de réponse déclenche
  // le rappel.
  // Triés chronologiquement (comme sortedByStart dans MatchesView.jsx) avant
  // d'en tirer les prochaines dates : sans ce tri, l'ordre venait de
  // Firestore et pouvait faire apparaître dans "nextDates" une date plus
  // lointaine avant une date plus proche.
  const upcomingWithinWindow = notFinished
    .filter((m) => daysUntilMatch(m, now) < UPCOMING_WINDOW_DAYS)
    .sort((a, b) => getMatchStart(a) - getMatchStart(b));
  const nextDates = [...new Set(upcomingWithinWindow.map((m) => m.date))].slice(
    0,
    UPCOMING_SESSIONS_COUNT
  );
  const nextSessions = groupMatchesBySession(
    upcomingWithinWindow.filter((m) => nextDates.includes(m.date))
  );
  // Un joueur occasionnel n'a pas la main pour répondre lui-même tant que
  // l'admin ne l'a pas fait pour lui (voir Availability.jsx) — lui afficher
  // ce rappel serait donc trompeur, puisqu'il n'a aucun bouton pour agir
  // dessus. On ne le lui montre jamais.
  //
  // Ajout convocation (voir lib/convocation.js) : ne relance jamais pour une
  // session dont la convocation n'est pas encore ouverte — même raison que
  // le filtre `dateTBD` ci-dessus (voir fix-rappel-presence-faux-positif-
  // matchs-tbd.md) : le joueur n'a alors aucun bouton pour répondre, un
  // rappel serait donc trompeur.
  //
  // Ajout du 10/10/2026 : un joueur (occasionnel) CONVOQUÉ par l'admin pour
  // une session reçoit lui aussi les boutons de réponse — le rappel s'affiche
  // donc pour cette session tant qu'il n'a pas répondu, même hors fenêtre de
  // convocation (voir getInvitedPlayerIds dans lib/convocation.js).
  const sessionNeedsAnswer = (session) => {
    const availability = getSessionAvailability(session);
    if (availability[connectedPlayer.id] !== undefined) return false;
    if (getInvitedPlayerIds(session).has(connectedPlayer.id)) return true;
    if (connectedPlayer.isOccasional) return false;
    return isConvocationOpen(session, now, presenceWindowDays);
  };
  const needsPresenceReminder = nextSessions.some(sessionNeedsAnswer);

  // Prochain événement ponctuel (soirée…) auquel le joueur n'a pas répondu.
  const eventToAnswer = (events || [])
    .filter((e) => getMatchTiming(e, now) === "upcoming" && hasPresence(e) && sessionNeedsAnswer([e]))
    .sort((a, b) => getMatchStart(a) - getMatchStart(b))[0];

  // Événement « pour info » (sans présences) dans les 7 prochains jours.
  const eventReminder = (events || [])
    .filter(
      (e) => !hasPresence(e) && getMatchTiming(e, now) === "upcoming" && daysUntilMatch(e, now) <= 7
    )
    .sort((a, b) => getMatchStart(a) - getMatchStart(b))[0];

  // Deux niveaux de rappel (29/11/2026) :
  // - GRAND bandeau d'alerte : le joueur n'a pas répondu à la PROCHAINE séance
  //   (avec 3 boutons de réponse directement dedans) ;
  // - petit rappel discret (bandeau ambre d'origine) : il a répondu à la
  //   prochaine séance mais pas à la suivante.
  // Pas d'alerte pour une séance déjà commencée : les boutons y sont verrouillés
  // pour un joueur ordinaire (voir isPostMatchLocked dans Availability.jsx).
  const nextSession = [...nextSessions].sort(
    (a, b) => getMatchStart(a[0]) - getMatchStart(b[0])
  )[0];
  const urgentSession =
    nextSession &&
    sessionNeedsAnswer(nextSession) &&
    (perms.editPastPresences || getMatchTiming(nextSession[0], now) === "upcoming")
      ? nextSession
      : null;
  const showSoftReminder = needsPresenceReminder && !urgentSession;

  // La réponse vit ici (et non dans le bandeau) pour que la fenêtre « Terrain
  // complet » reste affichée même quand le bandeau disparaît après la réponse.
  const { respond, saving, showReserveNotice, setShowReserveNotice } =
    useRespondToSession(urgentSession);

  const myLastFinished = [...matches]
    .filter(
      (m) =>
        m.type === "Saison" &&
        getMatchTiming(m, now) === "finished" &&
        (m.participants || []).some((p) => p.playerId === connectedPlayer.id)
    )
    .sort((a, b) => getMatchStart(b) - getMatchStart(a))[0];

  let owesMoney = null;
  if (myLastFinished && !connectedPlayer.isCreditor) {
    // Garde-fou (04/09/2026) : voir le même correctif dans PaymentModal.jsx —
    // un "participants" absent/mal formé sur un match ancien ne doit jamais
    // faire planter tout l'onglet Matchs pour tout le monde.
    const lastFinishedParticipants = Array.isArray(myLastFinished.participants)
      ? myLastFinished.participants
      : [];
    const me = lastFinishedParticipants.find((p) => p.playerId === connectedPlayer.id);
    // Paiement déjà signalé (« C'est payé ») : la balle est chez le créancier.
    if (me && me.paidStatus !== "paid" && me.paymentClaim?.status !== "pending") owesMoney = myLastFinished;
  }

  // Accroche motivante — reprend les stats déjà calculées ailleurs (série,
  // classement), juste mise en avant ici pour donner envie de se connecter.
  // Mémoïsé (04/09/2026) : `ranked` recalcule les statistiques complètes de
  // TOUS les joueurs du club (pas seulement les siennes) — le calcul le
  // plus lourd de tout l'onglet Matchs, sur le composant affiché en
  // permanence tout en haut de cet onglet. Ne se refait que si les matchs
  // ou les joueurs changent réellement.
  const myStats = useMemo(
    () => computePlayerStats(connectedPlayer.id, matches),
    [connectedPlayer.id, matches]
  );
  const myRank = useMemo(() => {
    // Même règle que ClubRankingBanner.jsx : occasionnels exclus par défaut,
    // et un match nul compte comme un match "décidé" (voir lib/stats.js), le
    // classement doit donc rester cohérent avec celui affiché dans l'onglet
    // Équipe.
    const ranked = players
      .filter((p) => !p.isOccasional)
      .map((p) => ({ id: p.id, stats: computePlayerStats(p.id, matches) }))
      .filter((r) => r.stats.wins + r.stats.losses + r.stats.draws > 0)
      .sort((a, b) => b.stats.winRate - a.stats.winRate || b.stats.wins - a.stats.wins);
    return ranked.findIndex((r) => r.id === connectedPlayer.id) + 1;
  }, [players, matches, connectedPlayer.id]);

  let hook = null;
  if (myStats.streak >= 2 && myStats.streakType === "win") {
    hook = `🔥 ${myStats.streak} victoires d'affilée — en forme !`;
  } else if (myRank > 0 && myRank <= 3) {
    hook = `🏆 ${myRank}${myRank === 1 ? "er" : "ème"} du Top 3 du club`;
  } else if (myStats.streak >= 2 && myStats.streakType === "loss") {
    hook = `💪 ${myStats.streak} défaites d'affilée — la revanche approche`;
  } else if (myStats.bestDuo) {
    const partnerName = players.find((p) => p.id === myStats.bestDuo.id)?.name;
    if (partnerName) hook = `🤝 Duo du feu avec ${getFirstName(partnerName)}`;
  }

  return (
    <div className="relative text-white px-1 pt-1 mb-5">
      {/* Boutons ronds en haut à droite du bloc : "matchs à reprogrammer"
          (admin/créancier, si besoin) et, pour l'admin uniquement, la
          clochette des désinscriptions tardives (déplacée ici le 19/10/2026
          depuis l'ancien bandeau supérieur, supprimé). */}
      <div className="absolute top-3 right-3 flex items-center gap-2">
        {tbdMatchesToHandle.length > 0 && (
          <button
            type="button"
            onClick={scrollToReprogramSection}
            aria-label={`${tbdMatchesToHandle.length} match${
              tbdMatchesToHandle.length > 1 ? "s" : ""
            } à reprogrammer — voir`}
            title="Match(s) à reprogrammer"
            className="relative p-2 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 transition-all"
          >
            <Icon.Calendar className="w-4 h-4" />
            <span className="absolute -top-1 -right-1 flex items-center justify-center w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none">
              !
            </span>
          </button>
        )}
        <AdminAlertsBell />
      </div>
      <p
        className={
          "pm-display font-bold text-xl mb-1 " +
          (perms.seeWithdrawalAlerts && tbdMatchesToHandle.length > 0 ? "pr-20" : perms.seeWithdrawalAlerts || tbdMatchesToHandle.length > 0 ? "pr-11" : "")
        }
      >
        Bonjour {getFirstName(connectedPlayer.name)} 👋
      </p>
      {mvpWinMatch && (
        <p className="text-sm bg-amber-400/25 border border-amber-300/40 rounded-xl px-2.5 py-1.5 mb-2 font-semibold">
          🥇 Bravo, tu as été élu homme du match lors du match précédent !
        </p>
      )}
      {hook && (
        <span className="inline-block bg-white/15 rounded-full px-2.5 py-1 text-xs font-semibold mb-2">
          {hook}
        </span>
      )}

      <div className="flex flex-col gap-1.5">
        {urgentSession && (
          <div
            role="alert"
            className="pm-alert-glow rounded-2xl border-2 border-rose-100 bg-gradient-to-br from-rose-600 to-orange-500 px-4 pt-4 pb-3.5 mb-1"
          >
            <div className="flex items-center gap-3">
              <div className="min-w-0">
                <p className="text-[19px] font-black uppercase leading-tight">
                  Alerte !
                  <br />
                  Tu n'as pas répondu !
                </p>
                <p className="text-[13px] font-semibold mt-1 leading-snug">
                  On compte sur toi pour les prochains matchs, dis-nous si tu seras là 🙂
                </p>
              </div>
            </div>
            <p className="mt-3 rounded-xl bg-black/25 px-3 py-2 text-[13px] font-bold">
              📅 {formatDateFR(urgentSession[0].date)} · {formatTimeFR(urgentSession[0].time)}
              {(() => {
                const clubs = [
                  ...new Set(urgentSession.map((m) => clubNameOnly(m.location)).filter(Boolean)),
                ];
                return clubs.length ? ` · ${clubs.join(" / ")}` : "";
              })()}
            </p>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {[
                { status: "present", label: "✓ Présent", color: "text-emerald-700" },
                { status: "absent", label: "✕ Absent", color: "text-rose-700" },
                { status: "unknown", label: "? Je ne sais pas", color: "text-amber-700" },
              ].map(({ status, label, color }) => (
                <button
                  key={status}
                  type="button"
                  disabled={saving}
                  onClick={() => respond(status)}
                  className={
                    "rounded-xl bg-white px-1 py-2.5 text-xs font-extrabold leading-tight active:scale-[0.97] transition-transform disabled:opacity-50 " +
                    color
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {showSoftReminder && (
          <p className="text-sm bg-amber-400/20 border border-amber-300/30 rounded-xl px-2.5 py-1.5">
            ⏰ N'oubliez pas d'indiquer votre présence pour les prochains matchs !
          </p>
        )}

        {eventToAnswer && (
          <p className="text-sm bg-amber-400/20 border border-amber-300/30 rounded-xl px-2.5 py-1.5">
            🎉 {eventToAnswer.title} le {formatDateFR(eventToAnswer.date)} : indiquez si vous serez là !
          </p>
        )}

        {eventReminder && (
          <p className="text-[11px] leading-4">
            📌 À noter : <span className="font-semibold">{eventReminder.title}</span>,{" "}
            {formatDateFR(eventReminder.date)} à {formatTimeFR(eventReminder.time)}
            {eventReminder.location ? ` – ${eventReminder.location}` : ""}.
          </p>
        )}

        {myUpcoming && (
          <p className="text-[11px] leading-4">
            📅 Vous jouez <span className="font-semibold">{formatDateFR(myUpcoming.date)}</span> à{" "}
            {formatTimeFR(myUpcoming.time)}
            {myUpcoming.location ? ` – ${myUpcoming.location}` : ""}.
          </p>
        )}

        {/* Cas neutre : le joueur a déjà répondu pour les prochaines
            sessions (donc pas de rappel) mais n'a de place confirmée nulle
            part — typiquement répondu "absent" aux prochains matchs (et pas
            encore répondu au-delà, ou absent pour le reste de la saison).
            Sans ce message, le bandeau resterait vide sous "Bonjour". */}
        {!needsPresenceReminder && !myUpcoming && (
          <p className="text-sm text-white/90">
            On espère te revoir vite sur les terrains 👋
          </p>
        )}
      </div>

      {showReserveNotice && <ReserveNoticeModal onClose={() => setShowReserveNotice(false)} />}

      {owesMoney && (
        <button
          type="button"
          onClick={() => {
            try {
              sessionStorage.setItem("pm-open-my-debts", "1");
            } catch {
              /* sessionStorage indisponible : on navigue quand même */
            }
            setView("stats");
          }}
          className="block w-full text-left text-sm mt-2 pt-2 border-t border-white/20 cursor-pointer active:opacity-70"
        >
          ⚠️ Vous devez encore régler{" "}
          <span className="font-semibold">
            {(owesMoney.matchFeePerPlayer || 0).toLocaleString("fr-FR")} €
          </span>{" "}
          pour le match du {formatDateFR(owesMoney.date)}.{" "}
          <span className="underline">Voir le détail →</span>
        </button>
      )}
    </div>
  );
}
