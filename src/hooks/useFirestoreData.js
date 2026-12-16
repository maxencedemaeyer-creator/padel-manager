// ─────────────────────────────────────────────────────────────────────────
// Hooks Firestore (lecture temps réel) — players & matches.
// ─────────────────────────────────────────────────────────────────────────
import { useState, useEffect } from "react";
import { collection, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "../firebase";
import { DEFAULT_PRESENCE_WINDOW_DAYS, DEFAULT_PRESENCE_LOCK_HOURS } from "../lib/constants";

export function usePlayers() {
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    try {
      const q = query(collection(db, "players"), orderBy("levelSortValue", "desc"));
      unsub = onSnapshot(
        q,
        (snap) => {
          setPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setLoading(false);
        },
        (error) => {
          console.error(error);
          alert("Erreur Firestore : " + error.message);
          setLoading(false);
        }
      );
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
      setLoading(false);
    }
    return () => unsub();
  }, []);

  return { players, loading };
}

export function useMatches() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    try {
      const q = query(
        collection(db, "matches"),
        orderBy("date", "asc"),
        orderBy("time", "asc")
      );
      unsub = onSnapshot(
        q,
        (snap) => {
          setMatches(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setLoading(false);
        },
        (error) => {
          console.error(error);
          alert("Erreur Firestore : " + error.message);
          setLoading(false);
        }
      );
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
      setLoading(false);
    }
    return () => unsub();
  }, []);

  return { matches, loading };
}

// Votes "Homme du match" (voir lib/mvp.js) — un document par match dans la
// collection "mvpVotes", champ "votes" = { voterId: candidateId }. Lecture
// temps réel de TOUTE la collection, utilisée pour compter le nombre de
// fois où chaque joueur a été élu (voir stats affichées dans "Équipe").
export function useMvpVotes() {
  const [mvpVotes, setMvpVotes] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    try {
      unsub = onSnapshot(
        collection(db, "mvpVotes"),
        (snap) => {
          setMvpVotes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setLoading(false);
        },
        (error) => {
          console.error(error);
          setLoading(false);
        }
      );
    } catch (error) {
      console.error(error);
      setLoading(false);
    }
    return () => unsub();
  }, []);

  return { mvpVotes, loading };
}

// Abonnements (ex-"saisons") — un document par lot généré depuis "Créer un
// abonnement" (voir CreateSeasonModal.jsx) : club, terrain(s), période,
// récurrence, tarif, et la liste des créanciers + leur créance de départ
// pour ce lot précis. Chaque match généré référence son abonnement via
// `match.abonnementId` — voir lib/stats.js (getCreditorClaims).
export function useAbonnements() {
  const [abonnements, setAbonnements] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    try {
      const q = query(collection(db, "abonnements"), orderBy("startDate", "asc"));
      unsub = onSnapshot(
        q,
        (snap) => {
          setAbonnements(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setLoading(false);
        },
        (error) => {
          console.error(error);
          setLoading(false);
        }
      );
    } catch (error) {
      console.error(error);
      setLoading(false);
    }
    return () => unsub();
  }, []);

  return { abonnements, loading };
}

// Clubs — entités réutilisables lors de la génération d'un abonnement
// (nom, adresse et logo optionnels, éditables depuis "Administration" →
// "Clubs", voir ManageClubsModal.jsx).
export function useClubs() {
  const [clubs, setClubs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    try {
      const q = query(collection(db, "clubs"), orderBy("name", "asc"));
      unsub = onSnapshot(
        q,
        (snap) => {
          setClubs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setLoading(false);
        },
        (error) => {
          console.error(error);
          setLoading(false);
        }
      );
    } catch (error) {
      console.error(error);
      setLoading(false);
    }
    return () => unsub();
  }, []);

  return { clubs, loading };
}

// Réglages globaux de l'app (document unique "settings/appConfig") — Fun
// Center pour tous les joueurs, et mode maintenance (voir
// src/views/AdminView.jsx). Par défaut (document absent ou champ absent),
// le Fun Center reste réservé à l'administrateur et la maintenance est
// désactivée.
export function useAppSettings() {
  const [settings, setSettings] = useState({
    gameCenterEnabled: false,
    maintenanceEnabled: false,
    presenceWindowDays: DEFAULT_PRESENCE_WINDOW_DAYS,
    // Ranking (voir claude/feature-ranking-padel-manager.md §6) — même
    // principe que gameCenterEnabled : par défaut (document absent ou champ
    // absent), le Ranking reste invisible pour les joueurs non-admin, le
    // temps pour l'admin de le valider sur les vrais matchs du club.
    rankingEnabled: false,
    // Gel de présence avant match (voir constants.js) — par défaut (document
    // absent ou champ absent), le gel est actif à sa valeur par défaut.
    presenceLockHours: DEFAULT_PRESENCE_LOCK_HOURS,
    // Décors festifs des cartes de match (Noël, Nouvel an…) : affichés par
    // défaut (document absent ou champ absent), l'admin peut les couper
    // depuis Administration → Réglages (champ `festiveEnabled`).
    festiveEnabled: true,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    try {
      unsub = onSnapshot(
        doc(db, "settings", "appConfig"),
        (snap) => {
          const data = snap.exists() ? snap.data() : {};
          setSettings({
            gameCenterEnabled: data.gameCenterEnabled === true,
            maintenanceEnabled: data.maintenanceEnabled === true,
            presenceWindowDays:
              typeof data.presenceWindowDays === "number" && data.presenceWindowDays > 0
                ? data.presenceWindowDays
                : DEFAULT_PRESENCE_WINDOW_DAYS,
            rankingEnabled: data.rankingEnabled === true,
            presenceLockHours:
              typeof data.presenceLockHours === "number" && data.presenceLockHours >= 0
                ? data.presenceLockHours
                : DEFAULT_PRESENCE_LOCK_HOURS,
            festiveEnabled: data.festiveEnabled !== false,
          });
          setLoading(false);
        },
        (error) => {
          console.error(error);
          setLoading(false);
        }
      );
    } catch (error) {
      console.error(error);
      setLoading(false);
    }
    return () => unsub();
  }, []);

  return { settings, loading };
}
