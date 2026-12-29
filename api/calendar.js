// ─────────────────────────────────────────────────────────────────────────
// Calendrier iPhone (29/12/2026) — abonnement « webcal » : le joueur ajoute
// une fois son adresse personnelle dans l'app Calendrier, puis son téléphone
// vient relire cette adresse tout seul, à son rythme. Lecture seule : rien ne
// revient du téléphone vers l'app.
//
//   POST { actingToken }      → { ok, token } : le jeton de l'adresse
//                               personnelle du joueur connecté, daté du jour
//                               (le calendrier commence à cette date) ;
//   POST { actingToken, action: "changed" } → une présence vient de changer :
//                               oublie le cache ci-dessous ;
//   GET  ?t=<jeton>           → le calendrier (.ics) de ce joueur.
//
// Économie Firebase : les téléphones de tout le club passent ici plusieurs
// fois par jour. Les matchs sont donc relus au plus une fois toutes les
// CACHE_MINUTES, tous joueurs confondus, et gardés dans un seul document
// (serverCache/calendar, inaccessible aux navigateurs : refus par défaut de
// firestore.rules). Ce cache est effacé dès qu'une présence change ou qu'une
// action est notée au journal (activity-log.js) : les 20 minutes ne sont qu'un
// filet de sécurité. Un passage coûte sinon 2 lectures.
// ─────────────────────────────────────────────────────────────────────────
import {
  CALENDAR_LAUNCH_DATE,
  clearCalendarCache,
  getAdminDb,
  signCalendarToken,
  verifyCalendarToken,
  verifySessionToken,
} from "./_firebaseAdmin.js";
import { brusselsNow, buildCalendar, slimMatch } from "./_calendarFeed.js";

const CACHE_MINUTES = 20;

async function loadClubData(db) {
  const cacheRef = db.collection("serverCache").doc("calendar");
  const cached = await cacheRef.get();
  if (cached.exists) {
    const { generatedAt, payload } = cached.data();
    if (Date.now() - generatedAt < CACHE_MINUTES * 60000) {
      return { generatedAt, ...JSON.parse(payload) };
    }
  }

  // Personne n'a pu se synchroniser avant le lancement : inutile de lire plus
  // loin. Chaque calendrier est ensuite coupé à sa propre date (`since`).
  const [matchSnap, clubSnap] = await Promise.all([
    db.collection("matches").where("date", ">=", CALENDAR_LAUNCH_DATE).get(),
    db.collection("clubs").get(),
  ]);
  const data = {
    // Un match reporté « à une date inconnue » garde son ancienne date en
    // base : il ne doit pas apparaître dans les calendriers.
    matches: matchSnap.docs
      .filter((d) => d.data().dateTBD !== true)
      .map((d) => slimMatch(d.id, d.data())),
    clubs: clubSnap.docs.map((d) => ({
      id: d.id,
      name: d.data().name || "",
      address: d.data().address || "",
      info: d.data().info || "",
      lat: d.data().lat ?? null,
      lng: d.data().lng ?? null,
    })),
  };
  const generatedAt = Date.now();
  try {
    // En texte : évite que Firestore indexe chaque champ de chaque match.
    await cacheRef.set({ generatedAt, payload: JSON.stringify(data) });
  } catch (error) {
    console.error("calendar cache error:", error);
  }
  return { generatedAt, ...data };
}

export default async function handler(req, res) {
  try {
    if (req.method === "POST") {
      const session = verifySessionToken(req.body?.actingToken);
      if (!session) {
        res.status(200).json({
          ok: false,
          error: "Session expirée : déconnecte-toi puis reconnecte-toi avec ton code.",
        });
        return;
      }
      if (req.body.action === "changed") {
        await clearCalendarCache(getAdminDb());
        res.status(200).json({ ok: true });
        return;
      }
      res.status(200).json({ ok: true, token: signCalendarToken(session.playerId, brusselsNow().slice(0, 10)) });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.status(405).json({ ok: false, error: "Méthode non autorisée." });
      return;
    }

    const link = verifyCalendarToken(req.query?.t);
    if (!link) {
      res.status(404).send("Calendrier introuvable.");
      return;
    }
    const { playerId, since } = link;
    const db = getAdminDb();
    const [playerSnap, clubData] = await Promise.all([
      db.collection("players").doc(playerId).get(),
      loadClubData(db),
    ]);
    const player = playerSnap.exists ? playerSnap.data() : null;
    const body = buildCalendar({
      ...clubData,
      since,
      player:
        player && player.archived !== true
          ? { id: playerId, isOccasional: player.isOccasional === true }
          : null,
      appUrl: `https://${req.headers.host}/`,
    });
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'inline; filename="padel-manager.ics"');
    res.setHeader("Cache-Control", "private, no-cache");
    res.setHeader("X-Robots-Tag", "noindex");
    res.status(200).send(body);
  } catch (error) {
    console.error("calendar error:", error);
    res.status(500).json({ ok: false, error: "Erreur serveur." });
  }
}
