// ─────────────────────────────────────────────────────────────────────────
// Thèmes festifs des cartes de match (décor automatique selon la date du
// match, sans aucun réglage ni écriture Firestore).
//
//   noel      : matchs datés du 21 au 26 décembre inclus
//   nouvelan  : matchs datés les 30 et 31 décembre et le 1er janvier
//
// Les périodes sont définies en « mois-jour » : elles se répètent chaque année.
// Pour ajouter un thème (Halloween, Pâques…), ajouter une entrée ici puis le
// animation correspondante dans components/matches/FestiveDecor.jsx.
// ─────────────────────────────────────────────────────────────────────────

// Retourne "noel" | "nouvelan" | null à partir d'une date « AAAA-MM-JJ ».
export function getFestiveTheme(dateStr) {
  if (typeof dateStr !== "string" || dateStr.length < 10) return null;
  const md = dateStr.slice(5, 10); // "MM-JJ"
  if (md >= "12-21" && md <= "12-26") return "noel";
  if (md === "12-30" || md === "12-31" || md === "01-01") return "nouvelan";
  return null;
}

// Émojis affichés à côté de l'heure, sur la même ligne, selon le thème.
export const FESTIVE_EMOJIS = {
  noel: "🎄⛄🎅❄️",
  nouvelan: "🍾✨🎊🎉",
};
