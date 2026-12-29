// ─────────────────────────────────────────────────────────────────────────
// Logique pure autour des matchs : horaires, statut, sets/score, places sur
// le terrain, regroupement par session. Aucune donnée Firestore ici.
// ─────────────────────────────────────────────────────────────────────────
import { useState, useEffect } from "react";
import { MATCH_DURATION_MINUTES, EVENT_DURATION_MINUTES, COURT_SLOT_DEFS } from "./constants";

// ── Matchs et événements ponctuels (29/12/2026, bouton « + ») ───────────
// Trois types de documents dans la collection "matches" :
//   "Saison"    : match d'un abonnement — le SEUL type pris en compte par la
//                 comptabilité (voir stats.js et settlement.js) ;
//   "Ponctuel"  : match isolé, hors comptabilité ;
//   "Événement" : soirée, repas… : un titre, un lieu et des présences, sans
//                 terrain ni score. Séparé des matchs dès App.tsx (`events` /
//                 `matches` dans le contexte) : la compta, les stats, le niveau
//                 et les jeux ne le reçoivent donc jamais.
export const ONE_OFF_MATCH_TYPE = "Ponctuel";
export const EVENT_TYPE = "Événement";
export function isEvent(match) {
  return match?.type === EVENT_TYPE;
}
// Un événement créé sans système de présences (`presenceEnabled: false`) est un
// simple rappel dans l'agenda : personne n'a à y répondre.
export function hasPresence(match) {
  return !(isEvent(match) && match.presenceEnabled === false);
}
export function isOneOff(match) {
  return match?.type === ONE_OFF_MATCH_TYPE || isEvent(match);
}

export function getMatchStart(match) {
  return new Date(`${match.date}T${match.time || "00:00"}:00`);
}
export function getMatchEnd(match) {
  return new Date(
    getMatchStart(match).getTime() +
      (isEvent(match) ? EVENT_DURATION_MINUTES : MATCH_DURATION_MINUTES) * 60000
  );
}

export function daysUntilMatch(match, now) {
  const start = getMatchStart(match);
  const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const nowDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((startDay - nowDay) / (1000 * 60 * 60 * 24));
}

// Le statut n'est plus déclenché manuellement par un bouton : il est calculé
// automatiquement à partir de l'heure de début encodée et de sa durée fixe.
//
// Un match reporté "à une date inconnue" (voir MatchSettingsModals.jsx →
// "Reporter à une date inconnue") retourne "tbd" plutôt qu'un statut basé
// sur son ancienne date : cette ancienne date reste en base à titre
// indicatif (jamais effacée), mais ne doit plus jamais servir à classer le
// match "à venir"/"en cours"/"terminé" — sinon il glisserait silencieusement
// dans les matchs "Terminés" dès que cette ancienne date est dépassée, alors
// qu'il doit au contraire rester bien visible, en attente d'une nouvelle
// date (voir MatchesView.jsx, section "Matchs à reprogrammer").
export function getMatchTiming(match, now = new Date()) {
  if (match.dateTBD) return "tbd";
  const start = getMatchStart(match);
  const end = getMatchEnd(match);
  if (now < start) return "upcoming";
  if (now < end) return "ongoing";
  return "finished";
}

// Un set peut être l'ancien format (chaîne "6-4") ou le nouveau ({a,b}) —
// on affiche les deux de la même façon.
export function getSetDisplay(set) {
  if (!set) return null;
  if (typeof set === "string") return set || null;
  if (typeof set === "object" && set.a !== "" && set.a != null && set.b !== "" && set.b != null) {
    return `${set.a}-${set.b}`;
  }
  return null;
}
// Le vainqueur est déduit automatiquement des sets encodés — pas de choix
// manuel : l'équipe qui remporte le plus de sets gagne le match.
export function computeWinnerFromSets(sets) {
  let winsA = 0;
  let winsB = 0;
  ["set1", "set2", "set3"].forEach((k) => {
    const set = sets[k];
    if (!set || typeof set !== "object") return;
    const a = Number(set.a);
    const b = Number(set.b);
    if (set.a === "" || set.b === "" || !Number.isFinite(a) || !Number.isFinite(b)) return;
    if (a > b) winsA += 1;
    else if (b > a) winsB += 1;
  });
  if (winsA > winsB) return "A";
  if (winsB > winsA) return "B";
  return null;
}
export function hasMatchScore(match) {
  const s = match.scores || {};
  return Boolean(getSetDisplay(s.set1) || getSetDisplay(s.set2) || getSetDisplay(s.set3));
}

// Un match "nul" : un vrai score a été encodé (au moins un set joué), les
// équipes sont fiables (pas de changement en cours de match), mais aucune
// des deux équipes n'a remporté plus de sets que l'autre (ex. 1 set partout)
// — computeWinnerFromSets renvoie alors `null`, exactement comme pour un
// match sans aucun score ("Pas de score"/amical). Cette fonction sert à
// distinguer explicitement les deux cas : un vrai match nul a bien un score
// à afficher et doit compter comme un match joué (pas une victoire) dans les
// statistiques, contrairement à un match sans score qui n'a aucun résultat
// exploitable (voir lib/stats.js et SessionCard.jsx/StatsView.jsx pour son
// affichage : pastille "N" plutôt que "Sans score").
export function isDraw(match) {
  return hasMatchScore(match) && !match.teamsUnreliable && !match.winningTeam;
}

export function useNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}


// Place chaque participant dans SA case fixe (team + côté). Les anciennes
// données qui n'ont qu'une équipe (sans côté) ou rien du tout se replacent
// automatiquement dans la première case encore libre, pour ne rien perdre
// à l'affichage.
export function getCourtSlots(match) {
  const participants = match.participants || [];
  const bySlot = {};

  COURT_SLOT_DEFS.forEach((def) => {
    bySlot[def.key] =
      participants.find((p) => p.team === def.team && p.courtSide === def.side) || null;
  });

  const legacyWithTeamOnly = participants.filter(
    (p) => (p.team === "A" || p.team === "B") && !p.courtSide && !Object.values(bySlot).includes(p)
  );
  legacyWithTeamOnly.forEach((p) => {
    const def = COURT_SLOT_DEFS.find((d) => d.team === p.team && !bySlot[d.key]);
    if (def) bySlot[def.key] = p;
  });

  const untracked = participants.filter(
    (p) => p.team !== "A" && p.team !== "B" && !Object.values(bySlot).includes(p)
  );
  untracked.forEach((p) => {
    const def = COURT_SLOT_DEFS.find((d) => !bySlot[d.key]);
    if (def) bySlot[def.key] = p;
  });

  return bySlot; // { topLeft, topRight, bottomLeft, bottomRight }
}


// Détermine l'ordre d'affichage des terrains d'une même session (le plus
// petit numéro en premier / à gauche), même si Firestore les renvoie dans un
// ordre différent d'une session à l'autre. Un match généré via un abonnement
// (voir CreateSeasonModal.jsx) porte désormais un champ structuré
// `match.court` — on s'appuie dessus en priorité. Pour un match plus ancien
// sans ce champ, on retombe sur l'ancienne méthode (extraire le numéro en
// fin de `location`, ex. "Club VG — Terrain 6" → 6), et à défaut sur un tri
// alphabétique du lieu, pour rester stable et prévisible.
function courtSortKey(match) {
  if (match.court != null && String(match.court).trim() !== "") {
    const n = Number(match.court);
    return { num: Number.isFinite(n) ? n : null, location: String(match.court) };
  }
  const location = match.location || "";
  const numMatch = location.match(/(\d+)\s*$/);
  return {
    num: numMatch ? Number(numMatch[1]) : null,
    location,
  };
}

function compareByCourt(a, b) {
  const ka = courtSortKey(a);
  const kb = courtSortKey(b);
  if (ka.num != null && kb.num != null && ka.num !== kb.num) return ka.num - kb.num;
  if (ka.num != null && kb.num == null) return -1;
  if (ka.num == null && kb.num != null) return 1;
  return ka.location.localeCompare(kb.location);
}

export function groupMatchesBySession(matches) {
  const map = new Map();
  matches.forEach((m) => {
    // Le club (clubId) fait désormais partie de la clé de regroupement, en
    // plus de la date et de l'heure : depuis que plusieurs abonnements
    // peuvent coexister sur la même période (voir CreateSeasonModal.jsx), il
    // est possible d'avoir deux clubs différents actifs à la même date/heure
    // — il ne faut jamais les fusionner sous une seule session. Les anciens
    // matchs sans clubId (créés avant cette fonctionnalité) partagent tous
    // le même repère "__legacy__" pour continuer à se regrouper exactement
    // comme avant (aucune régression sur les données existantes).
    //
    // Un match ponctuel n'a pas de clubId : on le regroupe par lieu (sans le
    // numéro de terrain), pour ne jamais fusionner deux matchs ponctuels joués
    // à la même heure à deux endroits différents, ni un ponctuel et la saison.
    const place =
      m.type === ONE_OFF_MATCH_TYPE
        ? `ponctuel:${(m.location || "")
            .replace(/\s*[-—]?\s*Terrain\s*\d+\s*$/i, "")
            .trim()
            .toLowerCase()}`
        : m.clubId || "__legacy__";
    const key = `${m.date}|${m.time}|${place}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(m);
  });
  return [...map.values()].map((group) => [...group].sort(compareByCourt));
}

// Créanciers de TOUTE la session (même date + heure + club, tous terrains
// confondus) à laquelle appartient ce match — pas seulement ceux figés sur
// CE terrain précis. Ajusté le 02/09/2026 suite à un cas réel : un créancier
// qui a financé un autre terrain de la même session (ex. Donald, créancier
// du Terrain 6, qui joue ce jour-là sur le Terrain 1 financé par quelqu'un
// d'autre) ne doit pas être traité comme un débiteur ordinaire sur CE
// terrain — il a déjà avancé de l'argent pour le club ce jour-là, juste sur
// un autre terrain. Utilisé partout où "être créancier ce jour-là" doit
// compter (pastille "Avancé", détail des impayés dans "Ma comptabilité"),
// par opposition aux avatars affichés à côté du nom d'un terrain
// (`CourtPanel.jsx`), qui eux restent volontairement limités à CE terrain
// précis (ils indiquent qui a financé CE terrain, pas qui est exempté).
//
// Retourne `null` quand aucun match de la session ne porte `creditorIds`
// (données générées avant le chantier du 02/09/2026) — l'appelant doit alors
// se replier sur l'ancien comportement (liste globale des créanciers).
// `sessionGroups` est optionnel : à passer si l'appelant a déjà calculé
// `groupMatchesBySession(allMatches)` lui-même (boucle sur plusieurs
// matchs), pour éviter de refaire ce regroupement à chaque appel.
export function getSessionCreditorIds(match, allMatches, sessionGroups = null) {
  const groups = sessionGroups || groupMatchesBySession(allMatches);
  const session = groups.find((group) => group.some((m) => m.id === match.id)) || [match];
  const hasAnyCreditorIds = session.some(
    (m) => Array.isArray(m.creditorIds) && m.creditorIds.length > 0
  );
  if (!hasAnyCreditorIds) return null;
  return new Set(session.flatMap((m) => (Array.isArray(m.creditorIds) ? m.creditorIds : [])));
}

// Un joueur donné est-il "créancier" pour CE match précis — soit parce
// qu'il figure parmi les créanciers de LA SESSION de ce match (voir
// getSessionCreditorIds ci-dessus), soit, à défaut de données de session
// (matchs plus anciens sans `creditorIds`), parce qu'il porte le statut
// global `isCreditor` sur sa fiche joueur. Ajouté le 02/09/2026 pour un
// usage précis : décider qui, en plus de l'admin, a le droit de voir ET de
// reprogrammer un match "à une date inconnue" (voir MatchesView.jsx,
// MyMatchSummary.jsx, CourtPanel.jsx) — les autres joueurs ne doivent ni le
// voir, ni pouvoir lui attribuer une date.
export function isPlayerMatchCreditor(match, allMatches, players, playerId) {
  const sessionCreditorIds = getSessionCreditorIds(match, allMatches);
  if (sessionCreditorIds) return sessionCreditorIds.has(playerId);
  return (players || []).some((p) => p.id === playerId && p.isCreditor === true);
}

// Matchs à exclure de l'affichage "en direct" (onglet Matchs) parce que leur
// abonnement a été clôturé/archivé depuis Administration (voir
// views/AdminView.jsx → section "Gestion des abonnements", ajoutée le
// 02/09/2026 soir). Un abonnement archivé garde TOUJOURS tous ses matchs
// intacts dans Firestore — rien n'est supprimé, Stats / Comptabilité /
// Administration continuent de tout calculer normalement dessus (ils lisent
// `matches` directement depuis le contexte, jamais via cette fonction) —
// seul l'onglet Matchs les masque, pour ranger une saison terminée et déjà
// entièrement réglée sans polluer la liste au quotidien. Un match sans
// `abonnementId` (match ponctuel créé à la volée, ou donnée très ancienne)
// n'est jamais concerné.
//
// Ajusté le 30/10/2026 (clôture forcée) : l'admin peut désormais clôturer
// un abonnement alors qu'il lui reste des matchs à venir (ex. un terrain
// déplacé à une date lointaine). Ces matchs-là restent TOUJOURS visibles
// (et donc payables) dans l'onglet Matchs ; seuls les matchs déjà terminés
// d'un abonnement clôturé sont rangés.
export function excludeArchivedSeasonMatches(matches, abonnements) {
  const archivedIds = new Set(
    (abonnements || []).filter((a) => a.archived === true).map((a) => a.id)
  );
  if (archivedIds.size === 0) return matches;
  return matches.filter(
    (m) =>
      !m.abonnementId || !archivedIds.has(m.abonnementId) || getMatchTiming(m) !== "finished"
  );
}
