// ─────────────────────────────────────────────────────────────────────────
// Onglet "Matchs" — bandeau personnel, dernier match joué, prochains matchs
// (les 2 prochaines dates, dans un horizon de 15 jours), reste de la saison,
// bouton « + » : création d'un match ou d'un événement ponctuel (admin, coach).
// ─────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from "react";
import { cn } from "../lib/utils";
import {
  daysUntilMatch,
  excludeArchivedSeasonMatches,
  getMatchStart,
  getMatchTiming,
  groupMatchesBySession,
  isPlayerMatchCreditor,
  useNow,
} from "../lib/matchLogic";
import { useAppData } from "../context/AppContext";
import Icon from "../components/icons/Icon";
import { EmptyState } from "../components/ui";
import { isCompositionPublished } from "../lib/composition";
import { MyMatchSummary } from "../components/matches/MyMatchSummary";
import { SessionCard, LastMatchCard, AvailabilitySessionCard } from "../components/matches/SessionCard";
import { ScoreReviewCard } from "../components/matches/ScoreReviewCard";
import { CourtPanel } from "../components/matches/CourtPanel";
import { CreateMatchModal } from "../components/matches/CreateMatchModal";
import { CreateChoiceModal, EventCard, EventFormModal } from "../components/matches/EventCard";

// Nombre max de jours après la date de connexion pendant lesquels un match à
// venir peut apparaître dans "Prochains matchs".
const UPCOMING_WINDOW_DAYS = 15;
// Nombre de dates de match (sessions) à afficher dans "Prochains matchs".
const UPCOMING_SESSIONS_COUNT = 2;
// Nombre de jours après la dernière session jouée pendant lesquels le bloc
// "Dernier match joué" reste visible (pour tout le monde).
const LAST_MATCH_WINDOW_DAYS = 15;
// Nombre de sessions (dates de match) affichées d'un coup dans "Reste de la
// saison", avant d'avoir besoin de cliquer sur "Charger plus". Les matchs
// sont déjà tous récupérés en une fois depuis Firebase (nécessaire pour que
// le reste de l'app — Stats, Comptabilité, jeux du Game Center — reste
// synchronisé en temps réel) : cette limite ne change rien au chargement
// des données, seulement au nombre de cartes construites et affichées d'un
// coup, qui peut devenir coûteux une fois la saison bien avancée.
const REST_OF_SEASON_PAGE_SIZE = 10;

export function MatchesView() {
  const { matches: allMatches, events, abonnements, perms, connectedPlayer, players } = useAppData();
  const now = useNow();
  const [filter, setFilter] = useState("upcoming");
  // Bouton « + » : null (fermé) | "choice" | "match" | "event".
  const [creating, setCreating] = useState(null);
  const closeCreate = () => setCreating(null);
  // Réinitialisé à REST_OF_SEASON_PAGE_SIZE à chaque bascule "À venir" /
  // "Terminés" (voir handleFilterChange plus bas), pour ne jamais se
  // retrouver bloqué sur un onglet qui affiche 0 carte alors qu'il y en a.
  const [restOfSeasonVisibleCount, setRestOfSeasonVisibleCount] = useState(
    REST_OF_SEASON_PAGE_SIZE
  );
  const handleFilterChange = (id) => {
    setFilter(id);
    setRestOfSeasonVisibleCount(REST_OF_SEASON_PAGE_SIZE);
  };

  // Tout ce bloc (filtrage/tri/regroupement des matchs) est mémoïsé
  // (04/09/2026) : ce sont des calculs qui parcourent TOUS les matchs
  // plusieurs fois de suite (tri, plusieurs filtres, regroupement par
  // session...), et "Matchs" est l'onglet affiché en permanence à tout le
  // monde. Sans mémoïsation, ils étaient refaits intégralement à CHAQUE
  // rendu du composant — y compris ceux qui n'ont rien à voir avec les
  // matchs (l'horloge `now` qui avance chaque minute, un simple clic sur
  // "+", une mise à jour temps réel d'une donnée sans rapport comme les
  // clubs) — un travail inutile qui grandit avec le nombre de matchs au fil
  // de la saison. Recalculé seulement quand une des données dont il dépend
  // change réellement (liste ci-dessous).
  const {
    matches,
    notFinished,
    visibleTbdMatches,
    nextGroup,
    nextSessions,
    lastGroup,
    lastSessions,
    otherSessions,
  } = useMemo(() => {
    // Ajout du 02/09/2026 (soir) : un abonnement clôturé depuis
    // Administration masque ses matchs ici, pour tout le monde (y compris
    // l'admin) — voir excludeArchivedSeasonMatches dans lib/matchLogic.js.
    // Rien n'est supprimé : réactiver l'abonnement les fait immédiatement
    // réapparaître.
    const matches = excludeArchivedSeasonMatches(allMatches, abonnements);

    // Matchs reportés "à une date inconnue" (voir MatchSettingsModals.jsx →
    // "Reporter à une date inconnue") : sortis du flux chronologique
    // habituel pour TOUT LE MONDE — leur ancienne date, gardée en base mais
    // ignorée (voir getMatchTiming → "tbd"), ne doit plus jamais servir à
    // les classer "à venir" / "terminé".
    const tbdMatches = matches.filter((m) => m.dateTBD);
    const datedMatches = matches.filter((m) => !m.dateTBD);

    // Affichés à part, dans leur propre section tout en bas de l'onglet
    // (pour que "Prochains matchs" reste la première chose vue par tout le
    // monde juste après le bloc "Bonjour") — et visibles UNIQUEMENT de
    // l'admin et du/des créancier(s) de chaque match concerné (voir
    // isPlayerMatchCreditor) : un joueur ordinaire n'a pas besoin de savoir
    // qu'un match doit être reprogrammé, seuls ceux qui peuvent agir dessus
    // le voient. Le bloc "Bonjour" (MyMatchSummary.jsx) affiche, pour ces
    // mêmes personnes, un petit bouton d'alerte qui amène directement ici.
    const visibleTbdMatches = tbdMatches.filter(
      (m) => perms.manageTBDMatches || isPlayerMatchCreditor(m, matches, players, connectedPlayer.id)
    );

    const sortedByStart = [...datedMatches].sort((a, b) => getMatchStart(a) - getMatchStart(b));
    const notFinished = sortedByStart.filter((m) => getMatchTiming(m, now) !== "finished");
    const finishedDesc = sortedByStart
      .filter((m) => getMatchTiming(m, now) === "finished")
      .sort((a, b) => getMatchStart(b) - getMatchStart(a));

    // Prochains matchs : les 2 prochaines dates de match à venir (que le
    // joueur y participe ou non), en ne gardant que celles qui ont lieu
    // dans les 15 jours suivant la date de connexion (ex. connexion le 1er
    // septembre → matchs visibles jusqu'au 15 septembre inclus).
    const upcomingWithinWindow = notFinished.filter(
      (m) => daysUntilMatch(m, now) < UPCOMING_WINDOW_DAYS
    );
    const nextDates = [...new Set(upcomingWithinWindow.map((m) => m.date))].slice(
      0,
      UPCOMING_SESSIONS_COUNT
    );
    const nextGroup = upcomingWithinWindow.filter((m) => nextDates.includes(m.date));

    // Dernier match joué : visible de TOUS les joueurs (modif du 25/09/2026),
    // qu'ils aient joué ou non — on ne joue que le jeudi, donc tout le monde
    // peut consulter les scores de la dernière session. Seule la session
    // terminée la plus récente est affichée (jamais d'accumulation) et le
    // bloc s'efface dès qu'une nouvelle session est en cours de jeu
    // ("ongoing") ; il réapparaît, avec la nouvelle session, quand celle-ci
    // est terminée. Sécurité : il disparaît aussi 15 jours calendrier après
    // la session. Les anciens matchs restent consultables plus bas, dans
    // les matchs terminés. Ne change RIEN aux droits d'ajout de manche /
    // d'encodage / de modification de score (voir MatchResultBlock dans
    // SessionCard.jsx).
    const newSessionInProgress = datedMatches.some((m) => getMatchTiming(m, now) === "ongoing");
    const lastPlayed = finishedDesc[0];
    const lastDate =
      lastPlayed &&
      !newSessionInProgress &&
      daysUntilMatch(lastPlayed, now) > -LAST_MATCH_WINDOW_DAYS
        ? lastPlayed.date
        : null;
    const lastGroup = lastDate ? finishedDesc.filter((m) => m.date === lastDate) : [];

    const highlightedIds = new Set([...nextGroup, ...lastGroup].map((m) => m.id));
    const otherMatches = sortedByStart.filter((m) => !highlightedIds.has(m.id));
    const otherFiltered = otherMatches.filter((m) =>
      filter === "upcoming"
        ? getMatchTiming(m, now) !== "finished"
        : getMatchTiming(m, now) === "finished"
    );
    // Regroupement en sessions calculé une seule fois ici (au lieu de dans
    // le JSX, et une seule fois pour "Prochains matchs"/"Dernier match
    // joué" aussi) pour pouvoir le paginer plus bas : seules les
    // REST_OF_SEASON_PAGE_SIZE premières sessions sont réellement
    // construites en cartes à l'écran.
    return {
      matches,
      notFinished,
      visibleTbdMatches,
      nextGroup,
      nextSessions: groupMatchesBySession(nextGroup),
      lastGroup,
      lastSessions: groupMatchesBySession(lastGroup),
      otherSessions: groupMatchesBySession(otherFiltered),
    };
  }, [allMatches, abonnements, perms.manageTBDMatches, connectedPlayer.id, players, now, filter]);

  // Liste affichée : sessions de match et événements ponctuels mélangés, dans
  // l'ordre chronologique. Les « prochains matchs » sont toujours visibles ; la
  // pagination porte sur le reste.
  const nextItems = filter === "upcoming" ? nextSessions : [];
  const listItems = [
    ...nextItems.map((session) => ({ kind: "next", session })),
    ...otherSessions.map((session) => ({ kind: "other", session })),
    ...(events || [])
      .filter((e) => (getMatchTiming(e, now) === "finished") === (filter === "done"))
      .map((e) => ({ kind: "event", session: [e] })),
  ].sort((a, b) => getMatchStart(a.session[0]) - getMatchStart(b.session[0]));
  const visibleItems = listItems.slice(0, nextItems.length + restOfSeasonVisibleCount);
  const remainingItemsCount = listItems.length - visibleItems.length;

  return (
    <div className="px-4 pt-4 pb-28 relative min-h-[70vh]">
      <MyMatchSummary now={now} />
      <ScoreReviewCard matches={matches} now={now} />

      {lastGroup.length > 0 && (
        <div className="mb-6">
          <div className="flex flex-col gap-3">
            {lastSessions.map((session) => (
              <LastMatchCard
                key={`${session[0].date}|${session[0].time}`}
                sessionMatches={session}
              />
            ))}
          </div>
        </div>
      )}

      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-sm text-white">
            {filter === "done" ? "Matchs terminés" : "Prochains matchs"}
          </h3>
          <div className="flex bg-[var(--color-surface)] border border-[var(--color-border)] rounded-full p-0.5">
            {[
              ["upcoming", "À venir"],
              ["done", "Terminés"],
            ].map(([id, label]) => (
              <button
                key={id}
                onClick={() => handleFilterChange(id)}
                className={cn(
                  "px-2 py-0.5 rounded-full text-[10px] font-semibold transition-all",
                  filter === id
                    ? "bg-sky-200 text-sky-900"
                    : "text-[var(--color-text-dim)]"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {listItems.length === 0 ? (
          <EmptyState
            icon={<Icon.Calendar className="w-6 h-6" />}
            title={
              filter === "done"
                ? "Aucun match terminé"
                : notFinished.length > 0
                ? "Aucun match dans les 15 prochains jours"
                : "Aucun match à venir"
            }
            subtitle={
              filter === "done"
                ? "Les matchs terminés apparaîtront ici."
                : notFinished.length > 0
                ? "Le prochain match programmé a lieu dans plus de 15 jours."
                : perms.createMatch
                ? "Créez un match ou un événement ponctuel avec le bouton + ci-dessous, ou lancez une saison complète depuis l'onglet Administration."
                : "Revenez plus tard, l'administrateur programmera bientôt de nouveaux matchs."
            }
          />
        ) : (
          <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:items-start">
            {visibleItems.map(({ kind, session }) => {
              const key = `${kind}|${session[0].id}`;
              if (kind === "event") return <EventCard key={key} event={session[0]} now={now} />;
              const restOfSeason = kind === "other";
              // La disposition du terrain (qui joue où) ne s'affiche plus
              // automatiquement : elle reste masquée aux joueurs tant que
              // l'administrateur n'a pas cliqué sur "Publier la
              // composition" pour cette session — lui, garde toujours la
              // vue complète pour pouvoir composer les équipes tranquillement.
              // Un match déjà terminé garde son affichage résultat habituel
              // (score compact) quel que soit l'état de publication — la
              // publication ne concerne que la composition d'un match à
              // venir. Pour un match pas encore joué, la composition ne
              // s'affiche aux joueurs qu'une fois publiée par l'admin ; lui,
              // garde la vue complète pour composer à l'avance.
              const finished = getMatchTiming(session[0], now) === "finished";
              // Terminés : admin et coach ont la même carte que les joueurs
              // (AvailabilitySessionCard), avec un bouton ⚙️ de gestion.
              const showComposition = !finished && (perms.seeUnpublishedComposition || isCompositionPublished(session));
              return showComposition ? (
                <SessionCard key={key} sessionMatches={session} now={now} />
              ) : (
                <AvailabilitySessionCard
                  key={key}
                  sessionMatches={session}
                  restOfSeason={restOfSeason}
                  now={now}
                />
              );
            })}
            {remainingItemsCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  setRestOfSeasonVisibleCount((c) => c + REST_OF_SEASON_PAGE_SIZE)
                }
                className="w-full lg:col-span-full py-3 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] text-sm font-semibold text-[var(--color-text-dim)] hover:border-[var(--color-lime)]/50 active:scale-[0.98] transition-all"
              >
                Charger plus ({remainingItemsCount} restant
                {remainingItemsCount > 1 ? "s" : ""})
              </button>
            )}
          </div>
        )}
      </div>

      {visibleTbdMatches.length > 0 && (
        <div id="matchs-a-reprogrammer" className="mb-6 scroll-mt-4">
          <h3 className="font-semibold text-sm text-white mb-1">
            Matchs à reprogrammer
          </h3>
          <p className="text-xs text-[var(--color-text-faint)] mb-2">
            Visible uniquement par vous (admin / créancier) tant qu'aucune
            nouvelle date n'est fixée.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleTbdMatches.map((m) => (
              <CourtPanel key={m.id} match={m} now={now} />
            ))}
          </div>
        </div>
      )}

      {perms.createMatch && (
        <button
          onClick={() => setCreating("choice")}
          aria-label="Ajouter un match ou un événement ponctuel"
          // (19/10/2026) Position calée au-dessus de la barre de navigation,
          // y compris sur les iPhone avec barre d'accueil (zone "safe-area").
          className="fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-20 w-14 h-14 rounded-full bg-sky-200 text-sky-900 flex items-center justify-center shadow-lg shadow-sky-300/50 active:scale-95 transition-all"
        >
          <Icon.Plus className="w-6 h-6" />
        </button>
      )}

      {creating === "choice" && <CreateChoiceModal onPick={setCreating} onClose={closeCreate} />}
      {creating === "match" && <CreateMatchModal onClose={closeCreate} />}
      {creating === "event" && <EventFormModal onClose={closeCreate} />}
    </div>
  );
}
