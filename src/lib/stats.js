// ─────────────────────────────────────────────────────────────────────────
// Calculs de statistiques et de comptabilité — dérivés en direct depuis
// les matchs, jamais depuis un compteur stocké qui pourrait dériver.
// ─────────────────────────────────────────────────────────────────────────
import {
  getMatchStart,
  getMatchTiming,
  groupMatchesBySession,
  getSessionCreditorIds,
  isDraw,
} from "./matchLogic";
import { expandRounds, roundIndexOf } from "./rounds";

// Petit garde-fou : un très ancien match (créé avant que le format actuel
// de "participants" se stabilise, ou une donnée corrompue par un souci
// réseau lors d'une écriture) peut avoir un champ "participants" absent ou
// dans un format inattendu (pas un tableau). Les méthodes de tableau
// (.filter/.some/.forEach/.find...) plantent immédiatement dans ce cas — et
// comme l'app n'a pas de filet de sécurité au niveau de l'affichage, une
// seule donnée de ce genre suffisait à faire disparaître tout l'écran
// (Comptabilité, Stats...) pour tout le monde, pas seulement pour le match
// concerné. On s'assure ici de toujours retomber sur un tableau (vide au
// pire) avant d'itérer dessus.
export function participantsOf(match) {
  return Array.isArray(match?.participants) ? match.participants : [];
}

// `players` est nécessaire pour dériver, match par match, les créanciers de
// LA SESSION de ce match (`getSessionCreditorIds`, avec repli sur la liste
// globale des créanciers pour un match sans `creditorIds`, données
// antérieures au 02/09/2026) — voir `selfReimbursed`/`selfPayableMatches`
// ci-dessous, corrigés le 04/09/2026.
export function getCreditorAccounting(creditorId, matches, players) {
  let totalPaidAllTime = 0; // tout paiement confirmé, peu importe la date du match
  let totalPaidPastMatches = 0; // uniquement les matchs déjà passés
  let totalPaidUpcomingMatches = 0; // payé D'AVANCE, pour des matchs pas encore joués
  let selfReimbursed = 0; // matchs déjà joués par le créancier lui-même, COUVERTS par sa créance
  let selfPastCoveredCount = 0;
  let selfUpcomingCoveredValue = 0; // matchs à venir COUVERTS par sa créance
  let selfUpcomingCoveredCount = 0;
  const paymentsReceived = []; // détail nominatif — matchs passés
  const paymentsReceivedUpcoming = []; // détail nominatif — matchs à venir, payés d'avance
  // Matchs joués par ce créancier mais NON couverts par sa créance (il n'est
  // créancier d'AUCUN terrain de la session de ce match) — il doit les payer
  // comme n'importe quel joueur. Nouveau le 04/09/2026, pour permettre à
  // "Ma consommation personnelle" (AccountingView.jsx) de distinguer les deux
  // cas — demande explicite de Max suite à un cas réel mal calculé.
  const selfPayableMatches = [];

  const sessionGroups = groupMatchesBySession(matches);
  const fallbackCreditorIds = new Set(
    (players || []).filter((p) => p.isCreditor === true).map((p) => p.id)
  );

  matches
    .filter((m) => m.type === "Saison")
    .forEach((m) => {
      const fee = m.matchFeePerPlayer || 0;
      const finished = getMatchTiming(m) === "finished";
      // Couvert par sa créance : ce créancier finance-t-il un terrain
      // quelconque de LA SESSION de ce match (même date + heure + club, tous
      // terrains confondus) ? Pas seulement CE terrain précis — un créancier
      // qui finance le Terrain 6 mais joue ce jour-là sur le Terrain 1 (par
      // ex. parce que le créancier du Terrain 1 est absent) reste couvert :
      // il a déjà avancé de l'argent pour le club ce jour-là, juste sur un
      // autre terrain (voir getSessionCreditorIds, matchLogic.js). Ce n'est
      // QUE lorsqu'AUCUN terrain de la session n'est le sien qu'un match
      // devient réellement "hors abonnement" et donc payant pour lui.
      const sessionCreditorIds =
        getSessionCreditorIds(m, matches, sessionGroups) || fallbackCreditorIds;
      const isCovered = sessionCreditorIds.has(creditorId);
      participantsOf(m).forEach((p) => {
        if (p.paidStatus === "paid" && p.creditorId === creditorId) {
          totalPaidAllTime += fee;
          // Détail complet (pas seulement le total) pour permettre l'affichage
          // nominatif "qui a remboursé quel match" dans CreditorPaymentsModal,
          // groupé par joueur — playerId est indispensable pour retrouver son
          // avatar, date/heure/lieu pour identifier le match sans ambiguïté.
          const entry = {
            key: `${m.id}-${p.playerId}`,
            matchId: m.id,
            // Même clé que groupMatchesBySession (matchLogic.js) : deux
            // matchs de la même session (même date + heure + club, mais des
            // terrains différents) partagent cette clé. Utilisé le
            // 04/09/2026 pour afficher "Remboursements par les autres
            // joueurs" en nombre de SESSIONS plutôt qu'en nombre de matchs
            // (AccountingView.jsx) — deux joueurs qui ont chacun réglé leur
            // place le même jour, sur deux terrains différents, comptent
            // pour 1 session, pas 2.
            sessionKey: `${m.date}|${m.time}|${m.clubId || "__legacy__"}`,
            playerId: p.playerId,
            name: p.name,
            fee,
            date: m.date,
            time: m.time || "",
            location: m.location || "Terrain",
          };
          if (finished) {
            totalPaidPastMatches += fee;
            paymentsReceived.push(entry);
          } else {
            totalPaidUpcomingMatches += fee;
            paymentsReceivedUpcoming.push(entry);
          }
        }
        if (p.playerId === creditorId) {
          if (isCovered) {
            if (finished) {
              selfReimbursed += fee;
              selfPastCoveredCount += 1;
            } else {
              selfUpcomingCoveredValue += fee;
              selfUpcomingCoveredCount += 1;
            }
          } else {
            selfPayableMatches.push({
              key: `${m.id}-${p.playerId}`,
              matchId: m.id,
              date: m.date,
              time: m.time || "",
              location: m.location || "Terrain",
              fee,
              finished,
              paid: p.paidStatus === "paid",
            });
          }
        }
      });
    });

  // Passés : le plus récent en premier. À venir : le plus proche en premier.
  paymentsReceived.sort((a, b) => new Date(b.date) - new Date(a.date));
  paymentsReceivedUpcoming.sort((a, b) => new Date(a.date) - new Date(b.date));
  selfPayableMatches.sort((a, b) => new Date(b.date) - new Date(a.date));
  const selfPayablePastCount = selfPayableMatches.filter((m) => m.finished).length;
  const selfPayableUpcomingCount = selfPayableMatches.length - selfPayablePastCount;
  const selfPayableTotal = selfPayableMatches.reduce((s, m) => s + m.fee, 0);

  return {
    totalPaidAllTime,
    totalPaidPastMatches,
    totalPaidUpcomingMatches,
    selfReimbursed,
    selfPastCoveredCount,
    selfUpcomingCoveredValue,
    selfUpcomingCoveredCount,
    paymentsReceived,
    paymentsReceivedUpcoming,
    selfPayableMatches,
    selfPayablePastCount,
    selfPayableUpcomingCount,
    selfPayableTotal,
  };
}

// Paiements effectués PAR un joueur (peu importe son rôle — joueur normal,
// créancier ou admin, voir "Mes paiements" dans StatsView.jsx) — le miroir
// de getCreditorAccounting côté payeur plutôt que côté créancier. Un
// créancier peut lui aussi apparaître ici : rien n'empêche qu'il rembourse
// un AUTRE créancier pour un match donné (ex. via PaymentModal.jsx), ce
// n'est alors plus une consommation personnelle "gratuite" mais un vrai
// paiement à tracer. Toujours filtré sur `p.paidStatus === "paid"` avec un
// `creditorId` renseigné — la consommation personnelle silencieuse d'un
// créancier sur son propre abonnement (voir `selfReimbursed` ci-dessus)
// n'utilise jamais ces deux champs et n'apparaît donc jamais ici.
export function getPlayerPayments(playerId, matches) {
  const payments = [];
  let total = 0;

  matches
    .filter((m) => m.type === "Saison")
    .forEach((m) => {
      const fee = m.matchFeePerPlayer || 0;
      participantsOf(m).forEach((p) => {
        if (p.playerId === playerId && p.paidStatus === "paid" && p.creditorId) {
          total += fee;
          payments.push({
            key: `${m.id}-${p.playerId}`,
            matchId: m.id,
            creditorId: p.creditorId,
            fee,
            date: m.date,
            time: m.time || "",
            location: m.location || "Terrain",
          });
        }
      });
    });

  // Le plus récent en premier — cohérent avec paymentsReceived côté créancier.
  payments.sort((a, b) => new Date(b.date) - new Date(a.date));
  return { total, payments };
}

// Détail nominatif de TOUS les impayés sur des matchs déjà joués, toute
// l'app confondue (pas filtré par créancier — voir "Ma comptabilité" qui
// affichait déjà cette liste en dur avant le chantier du 04/09/2026 : un
// impayé reste "l'affaire" de tous les créanciers puisque le joueur peut
// rembourser n'importe quel créancier de la session, voir "remboursement
// croisé" dans accounting-module-notes.md). Extrait ici en fonction
// partagée pour être réutilisé tel quel côté joueur par `getPlayerDebts`
// ci-dessous — une seule source de vérité pour ne jamais avoir deux calculs
// d'impayés qui divergent (voir aussi la suppression volontaire de
// `manualAdjustment`, plus jamais d'état saisi à la main en dehors de
// "Marquer payé").
//
// Chantier du 04/09/2026 (soir) — statut intermédiaire "owed" : un
// participant impayé peut désormais être explicitement assigné à un
// créancier précis (`paidStatus: "owed"` + `creditorId`, via
// AssignCreditorModal.jsx), sans que ça marque le match comme réglé. Ce
// n'est PAS un nouveau champ inventé : `creditorId` existait déjà, on
// l'utilise simplement aussi hors du cas "paid". `owedTo` ci-dessous
// distingue ce choix explicite de `creditorIds` (la liste des créanciers
// ÉLIGIBLES pour la session, inchangée) — tant que personne n'a assigné la
// dette, `owedTo` reste `null` et le joueur voit toujours la liste complète
// des créanciers possibles.
export function getUnpaidPastParticipations(matches, players) {
  const fallbackCreditorIds = new Set(
    (players || []).filter((p) => p.isCreditor).map((p) => p.id)
  );
  const sessionGroups = groupMatchesBySession(matches || []);
  return (matches || [])
    .filter((m) => m.type === "Saison" && getMatchTiming(m) === "finished")
    .flatMap((m) => {
      // Créanciers de LA SESSION de ce match (tous terrains confondus) —
      // à la fois ceux qui PEUVENT recevoir le paiement ("remboursement
      // croisé") et ceux qui sont EXEMPTÉS de payer ce match : un créancier
      // qui finance un autre terrain de la même session (ex. Donald,
      // créancier du Terrain 6, qui joue ce jour-là sur le Terrain 1 financé
      // par quelqu'un d'autre) reste exempté — il a déjà avancé de l'argent
      // pour le club ce jour-là, juste sur un autre terrain (voir
      // getSessionCreditorIds, matchLogic.js). Il ne redevient un débiteur
      // ordinaire que le jour où AUCUN terrain de la session n'est le sien.
      const sessionCreditorIds =
        getSessionCreditorIds(m, matches, sessionGroups) || fallbackCreditorIds;
      return participantsOf(m)
        .filter((p) => !sessionCreditorIds.has(p.playerId) && p.paidStatus !== "paid")
        .map((p) => ({
          key: `${m.id}-${p.playerId}`,
          matchId: m.id,
          playerId: p.playerId,
          name: p.name,
          fee: m.matchFeePerPlayer || 0,
          date: m.date,
          time: m.time || "",
          location: m.location || "Terrain",
          // Créanciers éligibles pour CE match précis — le joueur peut
          // régler auprès de n'importe lequel d'entre eux, pas uniquement
          // celui de son propre terrain (voir PaymentModal.jsx).
          creditorIds: [...sessionCreditorIds],
          // Créancier explicitement désigné pour CETTE dette (ou `null` si
          // encore non assigné) — voir le commentaire du chantier ci-dessus.
          owedTo: p.paidStatus === "owed" ? p.creditorId : null,
          // Signalement « C'est payé » du joueur (ou son refus par le
          // créancier) — voir lib/paymentClaims.js.
          claim: p.paymentClaim || null,
        }));
    })
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

// "Ce que je dois" — le miroir de getUnpaidPastParticipations côté débiteur
// plutôt que côté créancier (voir "Ce que je dois" dans StatsView.jsx,
// symétrique de "Mes paiements"/getPlayerPayments). Un match n'apparaît ici
// que si CE joueur précis y a une part encore non réglée.
export function getPlayerDebts(playerId, matches, players) {
  const debts = getUnpaidPastParticipations(matches, players).filter(
    (item) => item.playerId === playerId
  );
  const total = debts.reduce((s, d) => s + d.fee, 0);
  return { debts, total };
}

// ─────────────────────────────────────────────────────────────────────────
// Cumul par créancier — chantier du 18/09/2026, demande de Max : quand un
// joueur accumule plusieurs matchs impayés envers le MÊME créancier, les
// deux côtés doivent voir un total ("je dois 75 € à Untel pour 5 matchs"),
// pas 5 lignes séparées à 15 € chacune.
//
// Décision validée avec Max : seules les dettes DÉJÀ assignées explicitement
// à un créancier précis (`owedTo`, voir AssignCreditorModal.jsx / "Doit
// payer à…") entrent dans un cumul. Une dette pas encore assignée peut en
// théorie être réglée à N'IMPORTE QUEL créancier éligible de la session
// (remboursement croisé, voir accounting-module-notes.md) — l'additionner à
// un nom précis serait trompeur tant que ce choix n'a pas été fait. Ces
// dettes-là restent donc à l'unité, dans `ungrouped`, exactement comme avant
// ce chantier. C'est aussi une incitation naturelle à assigner : une dette
// n'entre dans le recap cumulé qu'une fois "Doit payer à…" cliqué dessus.
//
// Aucun nouveau champ Firestore : purement une étape d'agrégation en mémoire
// au-dessus de `getUnpaidPastParticipations`/`getPlayerDebts`, qui restent
// la seule source de vérité des impayés.
function groupAssignedDebts(items, keyOf, buildGroup) {
  const groups = new Map();
  const ungrouped = [];
  (items || []).forEach((item) => {
    if (!item.owedTo) {
      ungrouped.push(item);
      return;
    }
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, buildGroup(key, item));
    const group = groups.get(key);
    group.items.push(item);
    group.total += item.fee;
  });
  const groupList = [...groups.values()]
    .map((g) => ({
      ...g,
      count: g.items.length,
      // Plus ancien en premier dans le détail déplié — cohérent avec l'ordre
      // de getUnpaidPastParticipations.
      items: g.items.sort((a, b) => new Date(a.date) - new Date(b.date)),
    }))
    // Plus gros montant cumulé en premier — utile pour prioriser qui relancer.
    .sort((a, b) => b.total - a.total);
  return { groups: groupList, ungrouped };
}

// Regroupe les dettes d'UN SEUL joueur (résultat de `getPlayerDebts`) par
// créancier assigné. Utilisé par MyDebtsModal.jsx ("Ce que je dois", côté
// débiteur) — playerId est déjà fixé, seul le créancier varie d'une dette à
// l'autre.
export function groupDebtsByCreditor(items) {
  return groupAssignedDebts(
    items,
    (item) => item.owedTo,
    (key) => ({ groupKey: key, creditorId: key, items: [], total: 0 })
  );
}

// Regroupe une liste d'impayés couvrant PLUSIEURS joueurs (résultat de
// `getUnpaidPastParticipations`) par paire (joueur, créancier assigné).
// Utilisé par CreditorAccountingPanel.jsx (détail nominatif des impayés,
// vue créancier) : contrairement à MyDebtsModal, playerId varie aussi d'une
// dette à l'autre, donc la clé de regroupement doit inclure les deux.
export function groupDebtsByDebtor(items) {
  return groupAssignedDebts(
    items,
    (item) => `${item.playerId}|${item.owedTo}`,
    (key, item) => ({
      groupKey: key,
      playerId: item.playerId,
      playerName: item.name,
      creditorId: item.owedTo,
      items: [],
      total: 0,
    })
  );
}

// Tous les joueurs à traiter comme "créancier" pour l'affichage/l'attribution
// de paiement — pas seulement ceux ACTUELLEMENT cochés "Créancier" sur leur
// fiche (`player.isCreditor`), mais aussi ceux qui ont financé un abonnement
// par le passé (présents dans `abonnement.creditors[]`) même si la case a
// depuis été décochée. Corrigé le 02/09/2026 (audit paiements) : décocher
// "Créancier" sur un joueur le faisait disparaître de PaymentModal.jsx (plus
// moyen de lui attribuer un paiement pour ses anciens matchs déjà financés)
// et de la liste "Soldes des créanciers" d'AdminView.jsx, alors que ses
// créances/paiements historiques restaient bien réels dans les données.
export function getAllCreditorPlayerIds(players, abonnements) {
  const ids = new Set((players || []).filter((p) => p.isCreditor === true).map((p) => p.id));
  (abonnements || []).forEach((a) => {
    (a.creditors || []).forEach((c) => {
      if (c.playerId) ids.add(c.playerId);
    });
  });
  return ids;
}

// Créances de départ d'un créancier — une par abonnement où il apparaît
// dans `abonnement.creditors[]` (voir CreateSeasonModal.jsx : les
// créanciers et leur montant avancé sont désormais définis À LA GÉNÉRATION
// d'un abonnement, pas via un champ unique sur la fiche joueur). Un même
// créancier peut cumuler plusieurs abonnements (ex. deux terrains
// différents, ou une reconduction) — d'où une LISTE de créances plutôt
// qu'un seul montant. Le nombre de matchs couverts par chaque créance est
// désormais un décompte EXACT (les matchs générés portent `abonnementId`),
// et non plus une estimation par période de dates.
export function getCreditorClaims(creditorId, abonnements, matches) {
  const claims = (abonnements || [])
    .filter((a) => (a.creditors || []).some((c) => c.playerId === creditorId))
    .map((a) => {
      const entry = a.creditors.find((c) => c.playerId === creditorId);
      const coveredMatches = matches.filter((m) => m.abonnementId === a.id).length;
      return {
        abonnementId: a.id,
        label: a.label || null,
        clubId: a.clubId || null,
        courts: a.courts || [],
        startDate: a.startDate || null,
        endDate: a.endDate || null,
        amount: entry?.advancedAmount || 0,
        coveredMatches,
      };
    })
    .sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""));
  const total = claims.reduce((s, c) => s + (c.amount || 0), 0);
  return { claims, total };
}

// ─────────────────────────────────────────────────────────────────────────
// Versements entre créanciers (chantier du 30/10/2026, demande de Max après
// le cas réel de Donald). Un versement est un transfert d'argent RÉEL d'un
// créancier vers un autre, pour remettre deux comptabilités à l'équilibre
// (ex. Donald a encaissé 2 parts qui revenaient à Max). Il est rangé dans
// le document de l'abonnement concerné (`abonnement.transfers[]`), qui est
// déjà chargé par l'app : aucune lecture Firebase en plus, une seule
// écriture par versement.
//
// Effet sur le « reste net à récupérer » : celui qui VERSE a désormais moins
// d'argent en poche, son reste net AUGMENTE du montant ; celui qui REÇOIT a
// encaissé de l'argent, son reste net DIMINUE du montant.
// ─────────────────────────────────────────────────────────────────────────
export function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function getAbonnementTransfers(abonnement) {
  return Array.isArray(abonnement?.transfers)
    ? abonnement.transfers.filter((t) => t && t.fromId && t.toId && Number(t.amount) > 0)
    : [];
}

export function getCreditorTransfers(creditorId, abonnements) {
  let inTotal = 0;
  let outTotal = 0;
  const list = [];
  (abonnements || []).forEach((a) => {
    getAbonnementTransfers(a).forEach((t) => {
      if (t.fromId !== creditorId && t.toId !== creditorId) return;
      const amount = round2(t.amount);
      const direction = t.fromId === creditorId ? "out" : "in";
      if (direction === "out") outTotal += amount;
      else inTotal += amount;
      list.push({
        ...t,
        amount,
        direction,
        abonnementId: a.id,
        abonnementLabel: a.label || null,
      });
    });
  });
  // Le plus récent en premier.
  list.sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")));
  return { inTotal: round2(inTotal), outTotal: round2(outTotal), list };
}

// « Reste net à récupérer » d'un créancier, exactement le chiffre du grand
// bloc bleu de sa comptabilité (CreditorAccountingPanel.jsx) :
// Créance − Sa saison − Total perçu des autres + Versé − Reçu.
// Utilisé aussi par la fenêtre « À quel créancier ce joueur a-t-il payé ? »
// (PaymentModal.jsx) pour montrer l'effet d'un paiement AVANT de le valider.
export function getCreditorRemainingNet(creditorId, matches, players, abonnements) {
  const acc = getCreditorAccounting(creditorId, matches || [], players || []);
  const { total: advanced } = getCreditorClaims(creditorId, abonnements, matches || []);
  const { inTotal, outTotal } = getCreditorTransfers(creditorId, abonnements);
  return round2(
    advanced -
      (acc.selfReimbursed + acc.selfUpcomingCoveredValue) -
      acc.totalPaidAllTime +
      outTotal -
      inTotal
  );
}

// Nombre de matchs à venir (comptés en MATCHS individuels — un match par
// terrain — jamais en sessions, contrairement à d'autres compteurs de cette
// page) pour lesquels ce créancier EST créancier d'un abonnement, qu'il y
// joue lui-même ce jour-là ou non (indépendant de sa présence). Ajouté le
// 04/09/2026, demande de Max, pour remplacer en haut de "Ma comptabilité" le
// petit paragraphe générique "Calculé automatiquement..." par une phrase
// concrète : "Il vous reste X matchs restants dans votre abonnement."
// Basé sur `abonnement.creditors[]` + `match.abonnementId`, exactement comme
// `getCreditorClaims` ci-dessus (même source de vérité que le nombre de
// matchs couverts par une créance) — pas sur `match.creditorIds`, qui sert à
// un usage différent (exemption de paiement par session, voir
// `getSessionCreditorIds` dans matchLogic.js).
export function getCreditorRemainingMatchesCount(creditorId, abonnements, matches) {
  const creditorAbonnementIds = new Set(
    (abonnements || [])
      .filter((a) => (a.creditors || []).some((c) => c.playerId === creditorId))
      .map((a) => a.id)
  );
  if (creditorAbonnementIds.size === 0) return 0;
  return (matches || []).filter(
    (m) =>
      m.type === "Saison" &&
      m.abonnementId &&
      creditorAbonnementIds.has(m.abonnementId) &&
      getMatchTiming(m) !== "finished"
  ).length;
}

// Statistiques d'un joueur — uniquement sur les matchs déjà terminés.
// Coéquipier/adversaire ne sont comptabilisés que si l'équipe (team: "A"/"B")
// a été renseignée lors de l'assignation ; victoire/défaite uniquement si
// l'équipe gagnante a aussi été renseignée en fin de match. Utilise aussi la
// position fixe sur le terrain (Droite/Gauche) enregistrée à l'assignation.
//
// Depuis le 25/09/2026, tout est compté en MANCHES : un match compte pour une
// manche (sa composition de base), plus une manche par composition ajoutée
// depuis « Ajouter une manche » (voir lib/rounds.js). Avec une seule manche
// par session, rien ne change. Ces statistiques sont purement sportives : la
// comptabilité (getCreditorAccounting, getPlayerDebts…) ne passe JAMAIS par
// ici et reste sur la composition de base.
export function computePlayerStats(playerId, matches) {
  let played = 0;
  let wins = 0;
  let losses = 0;
  let draws = 0; // Matchs nuls (vrai score encodé, sets à égalité) — comptent
  // comme joués avec un résultat, mais ne sont ni une victoire ni une
  // défaite. Distincts des matchs sans score (amicaux), voir isDraw().
  const partnerCounts = new Map();
  const partnerWins = new Map();
  const opponentCounts = new Map();
  const opponentLosses = new Map();
  const positionCounts = { Droite: 0, Gauche: 0 };
  const positionResults = { Droite: { wins: 0, losses: 0 }, Gauche: { wins: 0, losses: 0 } };
  const history = [];

  expandRounds(matches).forEach((m) => {
    if (getMatchTiming(m) !== "finished") return;
    const participants = participantsOf(m);
    const me = participants.find((p) => p.playerId === playerId);
    if (!me) return;
    played += 1;

    // Équipes changées en cours de match : le match compte comme joué, mais
    // aucune donnée d'équipe n'est fiable (coéquipier/adversaire/victoire).
    // On l'enregistre quand même dans l'historique (résultat inconnu) pour
    // qu'une série de victoires/défaites s'arrête correctement dessus.
    if (m.teamsUnreliable) {
      history.push({ date: m.date, time: m.time, round: roundIndexOf(m), result: null });
      return;
    }

    let result = null; // "win" | "loss" | "draw" | null (non renseigné)
    if (me.team && m.winningTeam) {
      result = me.team === m.winningTeam ? "win" : "loss";
      if (result === "win") wins += 1;
      else losses += 1;
    } else if (me.team && isDraw(m)) {
      // Match nul : un vrai score existe, mais aucune équipe n'a gagné plus
      // de sets que l'autre. Compté à part (ni victoire ni défaite), mais
      // doit tout de même peser sur le pourcentage de victoires ci-dessous
      // (`decided`) puisque c'est un match joué avec un résultat réel — à ne
      // pas confondre avec un match sans score du tout (amical), qui lui
      // reste totalement hors du calcul du pourcentage.
      result = "draw";
      draws += 1;
    }

    if (me.courtSide === "Droite" || me.courtSide === "Gauche") {
      positionCounts[me.courtSide] += 1;
      if (result === "win") positionResults[me.courtSide].wins += 1;
      else if (result === "loss") positionResults[me.courtSide].losses += 1;
    }

    if (me.team) {
      participants.forEach((p) => {
        if (p.playerId === playerId || !p.team) return;
        if (p.team === me.team) {
          partnerCounts.set(p.playerId, (partnerCounts.get(p.playerId) || 0) + 1);
          if (result === "win") {
            partnerWins.set(p.playerId, (partnerWins.get(p.playerId) || 0) + 1);
          }
        } else {
          opponentCounts.set(p.playerId, (opponentCounts.get(p.playerId) || 0) + 1);
          if (result === "loss") {
            opponentLosses.set(p.playerId, (opponentLosses.get(p.playerId) || 0) + 1);
          }
        }
      });
    }

    history.push({ date: m.date, time: m.time, round: roundIndexOf(m), result });
  });

  const topOf = (map) => {
    let best = null;
    map.forEach((count, id) => {
      if (!best || count > best.count) best = { id, count };
    });
    return best;
  };

  // Bête noire : l'adversaire contre qui on perd le plus (pas simplement
  // celui qu'on affronte le plus souvent — un adversaire très fréquent mais
  // jamais vainqueur n'a rien d'une bête noire). `null` tant qu'aucune
  // défaite n'a été encaissée, même si des adversaires ont été affrontés.
  let topOpponent = null;
  opponentLosses.forEach((lossCount, id) => {
    if (!topOpponent || lossCount > topOpponent.losses) {
      topOpponent = { id, losses: lossCount, count: opponentCounts.get(id) || lossCount };
    }
  });

  // Duo gagnant : partenaire avec le meilleur taux de victoire (min. 2 matchs ensemble).
  let bestDuo = null;
  partnerCounts.forEach((count, id) => {
    if (count < 2) return;
    const w = partnerWins.get(id) || 0;
    const rate = Math.round((w / count) * 100);
    if (!bestDuo || rate > bestDuo.rate || (rate === bestDuo.rate && count > bestDuo.count)) {
      bestDuo = { id, count, wins: w, rate };
    }
  });

  // Série en cours : du match le plus récent vers le plus ancien, tant que
  // le résultat (victoire/défaite) reste identique.
  // (à date/heure égales, la manche la plus récente est la plus haute).
  history.sort(
    (a, b) =>
      new Date(`${b.date}T${b.time || "00:00"}`) - new Date(`${a.date}T${a.time || "00:00"}`) ||
      b.round - a.round
  );
  let streak = 0;
  let streakType = null;
  for (const entry of history) {
    if (!entry.result) break;
    if (streakType === null) {
      streakType = entry.result;
      streak = 1;
    } else if (entry.result === streakType) {
      streak += 1;
    } else break;
  }

  const favoritePosition =
    positionCounts.Droite === 0 && positionCounts.Gauche === 0
      ? null
      : positionCounts.Droite === positionCounts.Gauche
      ? "Équilibré"
      : positionCounts.Droite > positionCounts.Gauche
      ? "Droite"
      : "Gauche";

  // Meilleur ratio de victoires par position (min. 1 match décidé sur ce côté).
  const positionRate = (side) => {
    const { wins: w, losses: l } = positionResults[side];
    const decided = w + l;
    return decided > 0 ? Math.round((w / decided) * 100) : null;
  };
  const droiteRate = positionRate("Droite");
  const gaucheRate = positionRate("Gauche");
  let bestPositionRatio = null;
  if (droiteRate != null || gaucheRate != null) {
    if (droiteRate == null) bestPositionRatio = { side: "Gauche", rate: gaucheRate };
    else if (gaucheRate == null) bestPositionRatio = { side: "Droite", rate: droiteRate };
    else if (droiteRate === gaucheRate) bestPositionRatio = { side: "Égalité", rate: droiteRate };
    else
      bestPositionRatio =
        droiteRate > gaucheRate
          ? { side: "Droite", rate: droiteRate }
          : { side: "Gauche", rate: gaucheRate };
  }

  // Un match nul compte dans le dénominateur du pourcentage de victoires
  // (c'est un match joué avec un vrai résultat, pas une victoire) mais
  // jamais au numérateur — voir la demande de Max du 18/09/2026.
  const decided = wins + losses + draws;
  return {
    played,
    wins,
    losses,
    draws,
    winRate: decided > 0 ? Math.round((wins / decided) * 100) : 0,
    topPartner: topOf(partnerCounts),
    topOpponent,
    bestDuo,
    favoritePosition,
    positionRates: { Droite: droiteRate, Gauche: gaucheRate },
    bestPositionRatio,
    positionCounts,
    streak,
    streakType,
  };
}

// Série des 10 derniers matchs (du plus ancien au plus récent) — V (victoire),
// D (défaite), N (match nul : vrai score encodé, sets à égalité), ou X (match
// sans résultat exploitable : pas de score du tout, ou équipes changées en
// cours de match).
export function getRecentForm(playerId, matches, limit = 10) {
  const relevant = expandRounds(matches)
    .filter(
      (m) =>
        getMatchTiming(m) === "finished" &&
        participantsOf(m).some((p) => p.playerId === playerId)
    )
    .sort((a, b) => getMatchStart(a) - getMatchStart(b) || roundIndexOf(a) - roundIndexOf(b));

  return relevant.slice(-limit).map((m) => {
    const me = participantsOf(m).find((p) => p.playerId === playerId);
    let result = "X";
    if (!m.teamsUnreliable && me?.team && m.winningTeam) {
      result = me.team === m.winningTeam ? "V" : "D";
    } else if (!m.teamsUnreliable && me?.team && isDraw(m)) {
      result = "N";
    }
    return { id: m.id, date: m.date, result };
  });
}

// Face-à-face entre deux joueurs choisis : équipiers et adversaires,
// uniquement sur les matchs terminés avec une composition d'équipe fiable.
export function computeHeadToHead(idA, idB, matches) {
  let asOpponents = 0;
  let winsA = 0;
  let winsB = 0;
  let undecided = 0;
  let asPartners = 0;
  let partnerWins = 0;

  expandRounds(matches).forEach((m) => {
    if (getMatchTiming(m) !== "finished" || m.teamsUnreliable) return;
    const participants = participantsOf(m);
    const pa = participants.find((p) => p.playerId === idA);
    const pb = participants.find((p) => p.playerId === idB);
    if (!pa || !pb || !pa.team || !pb.team) return;

    if (pa.team === pb.team) {
      asPartners += 1;
      if (m.winningTeam && m.winningTeam === pa.team) partnerWins += 1;
    } else {
      asOpponents += 1;
      if (!m.winningTeam) undecided += 1;
      else if (m.winningTeam === pa.team) winsA += 1;
      else winsB += 1;
    }
  });

  return { asOpponents, winsA, winsB, undecided, asPartners, partnerWins };
}
