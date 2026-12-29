// ─────────────────────────────────────────────────────────────────────────
// Fabrication du calendrier (format iCalendar) d'un joueur — logique pure,
// sans Firebase. Utilisée par calendar.js.
//
// Quelques règles existent aussi dans src/lib (matchLogic.js, availability.js,
// composition.js, constants.js). Elles sont recopiées ici car ces fichiers
// importent React et le SDK navigateur, inutilisables côté serveur : si l'une
// change là-bas (regroupement en sessions, réserve…), la changer ici.
// ─────────────────────────────────────────────────────────────────────────
import { googleMapsUrl, hasCoords, wazeUrl } from "../src/lib/mapLinks.js";

const TIME_ZONE = "Europe/Brussels";
const EVENT_TYPE = "Événement";
const ONE_OFF_MATCH_TYPE = "Ponctuel";
// Durée réelle d'un match, affichée dans l'agenda (20h → 21h30). Volontairement
// différente des 60 min de MATCH_DURATION_MINUTES dans src/lib/constants.js, qui
// fait basculer l'app à 21h (scores, affichage…) : ne pas les aligner.
const MATCH_DISPLAY_MINUTES = 90;
// Durée affichée d'une soirée. Volontairement plus courte que les 6 h de
// EVENT_DURATION_MINUTES, qui ne sert qu'à garder l'événement dans « À venir ».
const EVENT_DISPLAY_MINUTES = 3 * 60;

// Heure d'été / d'hiver belge, exigée par le format pour situer les horaires.
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${TIME_ZONE}`,
  "BEGIN:DAYLIGHT",
  "DTSTART:19810329T020000",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "DTSTART:19961027T030000",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

// ── Dates : tout est manipulé en heure belge « telle quelle » (le serveur,
// lui, tourne en UTC) sous la forme "YYYY-MM-DDTHH:MM". ────────────────────
export function brusselsNow(now = new Date()) {
  return now.toLocaleString("sv-SE", { timeZone: TIME_ZONE }).slice(0, 16).replace(" ", "T");
}

function addMinutes(local, minutes) {
  return new Date(Date.parse(`${local}:00Z`) + minutes * 60000).toISOString().slice(0, 16);
}

export function daysBefore(isoDate, days) {
  return addMinutes(`${isoDate}T00:00`, -days * 1440).slice(0, 10);
}

const icsLocal = (local) => `${local.replace(/[-:]/g, "")}00`;
const icsUtc = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;

// ── Texte ────────────────────────────────────────────────────────────────
function escapeText(value) {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u001f\u007f]/g, "");
}

// Une ligne ne peut pas dépasser 75 octets : la suite va à la ligne, précédée
// d'une espace, sans jamais couper un accent ou un émoji en deux.
function foldLine(line) {
  const parts = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      parts.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n");
}

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "?";

const placeWithoutCourt = (location) =>
  String(location || "").replace(/\s*[-—]?\s*Terrain\s*\S+\s*$/i, "").trim();

function courtLabel(match) {
  const court =
    match.court ?? (String(match.location || "").match(/Terrain\s*(\S+)\s*$/i) || [])[1];
  return court == null || String(court).trim() === "" ? null : `Terrain ${court}`;
}

// ── Données ──────────────────────────────────────────────────────────────
// Ne garde d'un match que ce qui sert au calendrier (jamais les paiements) :
// c'est cette version allégée qui est mise en cache.
export function slimMatch(id, m) {
  return {
    id,
    type: m.type || null,
    date: m.date || null,
    time: m.time || null,
    location: m.location || "",
    court: m.court ?? null,
    clubId: m.clubId || null,
    locationClubId: m.locationClubId || null,
    lat: m.locationLat ?? null,
    lng: m.locationLng ?? null,
    title: m.title || "",
    note: m.note || "",
    presenceEnabled: m.presenceEnabled !== false,
    published: m.compositionPublished === true,
    availability: m.availability || {},
    invites: Array.isArray(m.convocationInvites) ? m.convocationInvites : [],
    participants: (Array.isArray(m.participants) ? m.participants : []).map((p) => ({
      playerId: p.playerId || null,
      name: p.name || "",
      team: p.team || null,
    })),
  };
}

// Même regroupement que groupMatchesBySession : une séance = une date, une
// heure et un lieu, quel que soit le nombre de terrains.
function groupSessions(matches) {
  const groups = new Map();
  matches.forEach((m) => {
    let place = m.clubId || "__legacy__";
    if (m.type === EVENT_TYPE) place = `event:${m.id}`;
    else if (m.type === ONE_OFF_MATCH_TYPE) {
      place = `ponctuel:${placeWithoutCourt(m.location).toLowerCase()}`;
    }
    const key = `${m.date}|${m.time}|${place}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  return [...groups.values()].map((group) =>
    group.sort(
      (a, b) =>
        String(courtLabel(a) || "").localeCompare(String(courtLabel(b) || ""), "fr", {
          numeric: true,
        }) || a.id.localeCompare(b.id)
    )
  );
}

// Situation du joueur pour une séance : "playing", "reserve", "pending"
// (à confirmer), "info" (rappel sans présences) ou null = pas dans SON
// calendrier (absent, occasionnel non convoqué, séance passée sans lui).
//
// Règle voulue par Max (29/12/2026) : présent → dans le calendrier ; absent →
// jamais ; pas encore répondu ou « je ne sais pas » → dans le calendrier
// aussi, exprès : pour s'en débarrasser, il faut répondre dans l'app.
function playerStatus(session, player, finished) {
  const first = session[0];
  const event = first.type === EVENT_TYPE;
  if (event && !first.presenceEnabled) return "info";
  const answer = session.map((m) => m.availability[player.id]).find((s) => s !== undefined);
  const placed = session.some((m) => m.participants.some((p) => p.playerId === player.id));
  // Match joué : c'est la composition réelle qui compte. À venir : « absent »
  // l'emporte, même si l'admin n'a pas encore retiré le joueur du terrain.
  if (placed && finished) return "playing";
  if (answer === "absent") return null;
  if (placed) return "playing";
  if (event && (answer === "present" || answer === "reserve")) return "playing";
  if (finished) return null;
  if (answer === "present" || answer === "reserve") return "reserve";
  const invited = session.some((m) => m.invites.includes(player.id));
  if (player.isOccasional && !answer && !invited) return null;
  return "pending";
}

// Équipes (sans numéro de terrain, inutile d'après Max), uniquement si l'admin a publié la composition de toute la séance.
function compositionLines(session) {
  const names = (m, team) =>
    m.participants.filter((p) => p.team === team).map((p) => firstName(p.name)).join(" & ") || "?";
  return session
    .filter((m) => m.participants.length > 0)
    .map((m) => `${names(m, "A")} vs ${names(m, "B")}`);
}

// Fiche du club : saison, ou club choisi pour un match / événement ponctuel.
// À défaut (anciens ponctuels), si le lieu tapé porte exactement son nom.
function findClub(match, clubs) {
  const id = match.clubId || match.locationClubId;
  if (!id && hasCoords(match)) return null; // adresse précise saisie à la main
  const typed = placeWithoutCourt(match.location).toLowerCase();
  return (
    clubs.find((c) => c.id === id) ||
    (typed && clubs.find((c) => c.name.trim().toLowerCase() === typed)) ||
    null
  );
}

// Lieu : texte affiché, et position exacte (propriété Apple → carte et
// itinéraire en un geste ; GEO → les autres agendas).
function locationLines(place) {
  const text = [place.name, place.address].filter(Boolean).join(", ");
  if (!text) return [];
  const lines = [`LOCATION:${escapeText(text)}`];
  if (hasCoords(place)) {
    const param = (value) => `"${String(value).replace(/["\r\n]/g, " ")}"`;
    lines.push(
      `GEO:${place.lat};${place.lng}`,
      `X-APPLE-STRUCTURED-LOCATION;VALUE=URI;X-ADDRESS=${param(place.address || place.name)};` +
        `X-APPLE-RADIUS=100;X-TITLE=${param(place.name || place.address)}:geo:${place.lat},${place.lng}`
    );
  }
  return lines;
}

const STATUS_TEXT = {
  playing: "✅ Tu joues.",
  reserve: "🕐 Tu es en réserve.",
  pending:
    "❓ On attend ta réponse ! Ouvre l'app et indique Présent ou Absent. Si tu réponds Absent, ce rendez-vous disparaît de ton calendrier.",
};

function sessionToVevent({ session, status, clubs, appUrl, stamp }) {
  const first = session[0];
  const event = first.type === EVENT_TYPE;
  const pending = status === "pending";

  const club = findClub(first, clubs);
  const place = club || {
    name: event ? first.location : placeWithoutCourt(first.location),
    lat: first.lat,
    lng: first.lng,
  };

  let summary;
  const description = [];
  if (event) {
    summary = `🎉 ${first.title || "Événement"}${pending ? " (à confirmer)" : ""}`;
    if (first.note) description.push(first.note, "");
    if (status === "playing") description.push("✅ Tu viens.");
    if (pending) description.push(STATUS_TEXT.pending);
  } else {
    const published = session.every((m) => m.published);
    const suffix = { reserve: " (réserve)", pending: " (à confirmer)" }[status] || "";
    summary = `${pending ? "❓" : "🎾"} Padel${suffix}`;
    description.push(STATUS_TEXT[status]);
    if (published) {
      const lines = compositionLines(session);
      if (lines.length > 0) description.push("", ...lines);
    }
  }
  if (club?.info) description.push("", `ℹ️ ${club.info}`);
  if (place.name || place.address) {
    description.push("", `🚗 Waze : ${wazeUrl(place)}`, `🗺️ Google Maps : ${googleMapsUrl(place)}`);
  }
  description.push("", `Ouvrir l'app : ${appUrl}`);

  const times = [];
  if (/^\d{2}:\d{2}$/.test(first.time || "")) {
    const start = `${first.date}T${first.time}`;
    const end = addMinutes(start, event ? EVENT_DISPLAY_MINUTES : MATCH_DISPLAY_MINUTES);
    times.push(`DTSTART;TZID=${TIME_ZONE}:${icsLocal(start)}`, `DTEND;TZID=${TIME_ZONE}:${icsLocal(end)}`);
  } else {
    times.push(`DTSTART;VALUE=DATE:${first.date.replace(/-/g, "")}`);
  }

  return [
    "BEGIN:VEVENT",
    // Plus petit id de la séance : l'identifiant ne change pas si on modifie
    // la date, donc l'iPhone déplace le rendez-vous au lieu d'en créer un autre.
    `UID:${session.map((m) => m.id).sort()[0]}@padel-manager`,
    `DTSTAMP:${stamp}`,
    ...times,
    `SUMMARY:${escapeText(summary)}`,
    ...locationLines(place),
    `DESCRIPTION:${escapeText(description.join("\n").trim())}`,
    `URL:${appUrl}`,
    `STATUS:${pending ? "TENTATIVE" : "CONFIRMED"}`,
    // Un match à confirmer ou un simple rappel ne rend pas « occupé ».
    `TRANSP:${status === "playing" ? "OPAQUE" : "TRANSPARENT"}`,
    "END:VEVENT",
  ];
}

// player : { id, isOccasional } ou null (joueur supprimé → calendrier vide,
// ce qui efface proprement les matchs de son téléphone).
export function buildCalendar({ matches, clubs, player, appUrl, generatedAt, now = new Date() }) {
  const nowLocal = brusselsNow(now);
  const stamp = icsUtc(generatedAt);
  const events = [];
  if (player) {
    groupSessions(matches).forEach((session) => {
      const first = session[0];
      const duration = first.type === EVENT_TYPE ? EVENT_DISPLAY_MINUTES : MATCH_DISPLAY_MINUTES;
      const start = `${first.date}T${/^\d{2}:\d{2}$/.test(first.time || "") ? first.time : "23:59"}`;
      const status = playerStatus(session, player, addMinutes(start, duration) <= nowLocal);
      if (!status) return;
      events.push(
        ...sessionToVevent({ session, status, clubs, appUrl, stamp })
      );
    });
  }
  return (
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Padel Manager//Calendrier//FR",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "NAME:Padel Manager",
      "X-WR-CALNAME:Padel Manager",
      `X-WR-TIMEZONE:${TIME_ZONE}`,
      // Fréquence de mise à jour suggérée au téléphone (il reste seul maître).
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      "X-PUBLISHED-TTL:PT1H",
      "X-APPLE-CALENDAR-COLOR:#3FA47C",
      ...VTIMEZONE,
      ...events,
      "END:VCALENDAR",
    ]
      .map(foldLine)
      .join("\r\n") + "\r\n"
  );
}
