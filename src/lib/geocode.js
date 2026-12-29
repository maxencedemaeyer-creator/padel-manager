// ─────────────────────────────────────────────────────────────────────────
// Recherche d'une adresse (fiche club) : renvoie les adresses trouvées avec
// leur position GPS. Service gratuit OpenStreetMap (Nominatim), sans clé ; il
// interdit la recherche à chaque lettre tapée : uniquement sur clic du bouton.
// ─────────────────────────────────────────────────────────────────────────
function shortAddress(a, fallback) {
  const street = [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(" ");
  const city = [a.postcode, a.city || a.town || a.village || a.municipality]
    .filter(Boolean)
    .join(" ");
  return [street, city].filter(Boolean).join(", ") || fallback;
}

export async function searchAddress(query) {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    limit: "5",
    countrycodes: "be,fr,lu,nl",
    "accept-language": "fr",
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
  if (!response.ok) throw new Error("Recherche d'adresse indisponible.");
  const results = await response.json();
  return results.map((r) => {
    const a = r.address || {};
    // Numéro tapé mais inconnu de la carte (seule la rue est trouvée) : on garde
    // le texte saisi, plus précis, et on ne prend que la position.
    const typedNumber = /\d/.test(query.replace(a.postcode || "", ""));
    return {
      id: r.place_id,
      name: r.name && r.name !== a.road ? r.name : "",
      address: !a.house_number && a.road && typedNumber ? query : shortAddress(a, r.display_name),
      lat: Number(r.lat),
      lng: Number(r.lon),
    };
  });
}
