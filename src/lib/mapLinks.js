// ─────────────────────────────────────────────────────────────────────────
// Liens d'itinéraire vers un lieu. Partagé avec le serveur (api/_calendarFeed.js) :
// ne rien importer ici (ni React, ni Firebase).
// ─────────────────────────────────────────────────────────────────────────
export function hasCoords(place) {
  return Number.isFinite(place?.lat) && Number.isFinite(place?.lng);
}

const placeText = (place) => [place?.name, place?.address].filter(Boolean).join(", ");

// Position GPS si on l'a, sinon l'adresse (ou à défaut le nom).
export function wazeUrl(place) {
  const target = hasCoords(place)
    ? `ll=${place.lat},${place.lng}`
    : `q=${encodeURIComponent(place?.address || placeText(place))}`;
  return `https://waze.com/ul?${target}&navigate=yes`;
}

export function googleMapsUrl(place) {
  // Avec une adresse, le texte donne un vrai lieu plutôt qu'une épingle anonyme.
  const query =
    !place?.address && hasCoords(place) ? `${place.lat},${place.lng}` : placeText(place);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
