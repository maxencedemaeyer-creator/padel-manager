// ─────────────────────────────────────────────────────────────────────────
// Portier global : dès qu'un match "Terminé" n'a pas encore de score et que
// la fenêtre de POST_MATCH_ENCODE_WINDOW_HOURS heures n'est pas dépassée,
// propose aux joueurs de ce match, et à eux seuls quel que soit leur rôle
// (admin, coach et créanciers compris — 24/12/2026), d'encoder le score lui-même — sans attendre que l'admin s'en charge.
// Monté une seule fois dans App.tsx, donc actif peu importe l'onglet ouvert.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { POST_MATCH_ENCODE_WINDOW_HOURS } from "../../lib/constants";
import { getMatchEnd, getMatchTiming, hasMatchScore, useNow } from "../../lib/matchLogic";
import { useAppData } from "../../context/AppContext";
import { PostMatchModal } from "./PostMatchModal";

export function PostMatchPrompt() {
  const { connectedPlayer, matches } = useAppData();
  const now = useNow();
  // Fermetures de la session en cours — volontairement pas persisté : le
  // rappel réapparaîtra à la prochaine ouverture du site tant que le score
  // manque et que la fenêtre de 24h n'est pas dépassée.
  const [dismissedIds, setDismissedIds] = useState(() => new Set());

  const eligible = matches.filter((m) => {
    if (dismissedIds.has(m.id)) return false;
    if (getMatchTiming(m, now) !== "finished") return false;
    // "Pas de score" (match amical / équipes changées) est une réponse
    // valable au même titre qu'un vrai score : matchType passe à "Amical"
    // sans qu'aucun set ne soit rempli (voir PostMatchModal.noScore). Ne
    // vérifier que hasMatchScore() ici faisait donc réapparaître le rappel
    // à chaque ouverture de l'app tant que la fenêtre de 24h n'était pas
    // dépassée, même après réponse.
    if (hasMatchScore(m) || m.matchType === "Amical") return false;
    const end = getMatchEnd(m);
    const windowEnd = new Date(end.getTime() + POST_MATCH_ENCODE_WINDOW_HOURS * 3600000);
    if (now < end || now > windowEnd) return false;
    return (m.participants || []).some((p) => p.playerId === connectedPlayer.id);
  });

  // Le plus ancien match terminé en attente de score d'abord.
  const sorted = [...eligible].sort((a, b) => getMatchEnd(a) - getMatchEnd(b));

  const target = sorted[0];
  if (!target) return null;

  const dismiss = () => setDismissedIds((prev) => new Set(prev).add(target.id));

  return <PostMatchModal key={target.id} match={target} onClose={dismiss} />;
}
