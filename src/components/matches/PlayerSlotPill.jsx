// ─────────────────────────────────────────────────────────────────────────
// Place d'un terrain en version compacte (pastille ronde), posée sur le
// terrain dessiné par CourtPanel : avatar, pastille Niveau, prénom.
//
// Purement visuel : mêmes données et mêmes clics que l'ancienne carte
// (PlayerSlotCard, toujours utilisée par les modales PickPlayer/PostMatch).
// Aucune écriture Firestore ici ; les paiements ne passent plus par cette
// vue, ils se font dans "Ma comptabilité".
// ─────────────────────────────────────────────────────────────────────────
import { cn, getFirstName, normalizeSide } from "../../lib/utils";
import { getPlayerRatingState } from "../../lib/levelRating";
import { PlayerAvatar } from "../players/PlayerAvatar";

export function PlayerSlotPill({
  participant,
  playerRecord,
  canAssign,
  canSelfManage,
  isSelfSlot,
  slotTeam,
  isWinningTeam,
  showLevel,
  onAssignClick,
  onSelfClick,
}) {
  const clickable = canAssign || canSelfManage;
  const handleClick = canAssign ? onAssignClick : canSelfManage ? onSelfClick : undefined;
  const interactive = clickable
    ? "cursor-pointer active:scale-95 transition-transform"
    : "";

  if (!participant) {
    return (
      <div
        role={clickable ? "button" : undefined}
        tabIndex={clickable ? 0 : undefined}
        aria-label={`Emplacement libre, équipe ${slotTeam}`}
        onClick={handleClick}
        className={cn("flex flex-col items-center justify-start h-[78px] min-w-0 text-white", interactive)}
      >
        <span
          className={cn(
            "w-[50px] h-[50px] rounded-full flex items-center justify-center border-2 border-dashed text-2xl font-light leading-none",
            clickable ? "border-white/90 bg-white/15" : "border-white/60 bg-white/10"
          )}
        >
          +
        </span>
        <span className="mt-3 text-xs font-semibold [text-shadow:0_1px_2px_rgba(0,0,0,0.45)]">
          {canSelfManage ? "S'inscrire" : "Libre"}
        </span>
      </div>
    );
  }

  const rating = getPlayerRatingState(playerRecord);
  const side = normalizeSide(playerRecord?.preferredSide);
  const roleLabel =
    side === "Droite" ? "Joueur de droite" : side === "Gauche" ? "Joueur de gauche" : "Polyvalent";
  const fullName = playerRecord?.name || participant.name;

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      title={roleLabel}
      onClick={handleClick}
      className={cn("relative flex flex-col items-center justify-start h-[78px] min-w-0 text-white", interactive)}
    >
      <span className="relative mb-3">
        <PlayerAvatar
          player={playerRecord}
          size={50}
          className={cn(
            "ring-[3px] shadow-md",
            isWinningTeam ? "ring-amber-300" : isSelfSlot ? "ring-white" : "ring-white/85"
          )}
        />
        {showLevel && (
          <span
            title="Niveau"
            className="absolute left-1/2 -bottom-2.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-1.5 text-[10px] font-extrabold leading-[14px] shadow text-[var(--color-lime-dim)]"
          >
            🎾 {rating.hasRanking ? rating.score.toFixed(1).replace(".", ",") : "N.C."}
          </span>
        )}
      </span>
      {/* Le nom affiché reflète la fiche joueur actuelle (playerRecord), avec
          repli sur l'instantané figé dans participant.name si la fiche a été
          supprimée — comme dans PlayerSlotCard. */}
      <span className="max-w-full truncate text-xs font-semibold [text-shadow:0_1px_2px_rgba(0,0,0,0.45)]">
        {isWinningTeam && "🏆 "}
        <span className="sm:hidden">{getFirstName(fullName)}</span>
        <span className="hidden sm:inline">{fullName}</span>
      </span>
      {isSelfSlot && canSelfManage && (
        <span className="absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap text-[9px] font-semibold underline decoration-white/60 [text-shadow:0_1px_2px_rgba(0,0,0,0.45)]">
          se désinscrire
        </span>
      )}
    </div>
  );
}
