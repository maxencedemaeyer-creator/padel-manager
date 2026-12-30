// ─────────────────────────────────────────────────────────────────────────
// Confirmation des scores, en haut de l'onglet Matchs (voir lib/scoreReview.js) :
//   - joueurs de la manche : « C'est correct » / « Signaler une erreur » ;
//   - admin et coach : les scores signalés, à corriger ou à maintenir.
// Rien ne s'affiche quand il n'y a rien à faire.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { formatDateFR, getFirstName } from "../../lib/utils";
import { logActivity, matchLabel, scoreLabel } from "../../lib/activityLog";
import { canEditExistingScore } from "../../lib/permissions";
import { sessionKeyOf } from "../../lib/rounds";
import {
  answerReview,
  closeReview,
  getReportedReviews,
  getReviewsToAnswer,
} from "../../lib/scoreReview";
import { useAppData } from "../../context/AppContext";
import { Button, Modal } from "../ui";
import { EndMatchModal } from "./EndMatchModal";
import { RoundModal } from "./RoundModal";

const CARD = "rounded-2xl border bg-white p-4";

export function ScoreReviewCard({ matches, now }) {
  const { connectedPlayer, players, perms } = useAppData();
  const [busyId, setBusyId] = useState(null);
  const [reporting, setReporting] = useState(null); // score en cours de signalement
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(null); // score en cours de correction

  const toAnswer = getReviewsToAnswer(matches, connectedPlayer.id, now);
  const reported = perms.editAnyScore || perms.editRecentScores
    ? getReportedReviews(matches).filter((r) => canEditExistingScore(perms, r.match, now))
    : [];

  const nameOf = (id) => {
    const p = players.find((pl) => pl.id === id);
    return p ? getFirstName(p.name) : "Un joueur";
  };
  const teamOf = (round, team) =>
    (round.participants || [])
      .filter((p) => p.team === team)
      .map((p) => nameOf(p.playerId))
      .join(" & ") || "—";

  const run = async (item, action, onDone) => {
    setBusyId(item.id);
    try {
      await action();
      onDone?.();
    } catch (error) {
      alert("Erreur : " + error.message);
    } finally {
      setBusyId(null);
    }
  };

  const sendReport = () =>
    run(
      reporting,
      () => answerReview(reporting, connectedPlayer.id, "error", note),
      () => {
        logActivity(
          "score",
          `Score signalé comme faux : ${scoreLabel(reporting.round.scores)} — ${matchLabel(reporting.match)}${note.trim() ? ` (« ${note.trim()} »)` : ""}`
        );
        setReporting(null);
      }
    );

  const result = ({ round }) => (
    <p className="text-sm">
      {teamOf(round, "A")} <span className="font-bold pm-mono">{scoreLabel(round.scores)}</span>{" "}
      {teamOf(round, "B")}
    </p>
  );

  return (
    <>
      {reported.length > 0 && (
        <div className={`${CARD} border-rose-300 mb-4`}>
          <p className="text-xs font-bold uppercase tracking-wide text-rose-700">Score signalé</p>
          {reported.map((item) => (
            <div key={item.id} className="pt-3 mt-3 border-t border-[var(--color-border)] first-of-type:border-t-0 first-of-type:mt-0">
              <p className="text-xs text-[var(--color-text-dim)] mb-0.5">
                {formatDateFR(item.match.date)}
              </p>
              {result(item)}
              {item.reports.map((r) => (
                <p key={r.playerId} className="text-xs text-rose-700 mt-1 break-words">
                  {nameOf(r.playerId)} signale une erreur{r.note ? ` : « ${r.note} »` : "."}
                </p>
              ))}
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Button
                  variant="secondary"
                  className="!text-xs"
                  disabled={busyId === item.id}
                  onClick={() =>
                    run(item, () => closeReview(item), () =>
                      logActivity(
                        "score",
                        `Signalement classé, score maintenu : ${scoreLabel(item.round.scores)} — ${matchLabel(item.match)}`
                      )
                    )
                  }
                >
                  Le score est juste
                </Button>
                <Button
                  className="!text-xs"
                  disabled={busyId === item.id}
                  onClick={() => setEditing(item)}
                >
                  Corriger le score
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {toAnswer.length > 0 && (
        <div className={`${CARD} border-amber-300 mb-4`}>
          <p className="text-xs font-bold uppercase tracking-wide text-amber-700">
            {toAnswer.length > 1 ? "Scores à vérifier" : "Score à vérifier"}
          </p>
          {toAnswer.map((item) => (
            <div key={item.id} className="pt-3 mt-3 border-t border-[var(--color-border)] first-of-type:border-t-0 first-of-type:mt-0">
              <p className="text-xs text-[var(--color-text-dim)] mb-0.5">
                {nameOf(item.review.by)} a {item.review.edited ? "corrigé" : "encodé"} ·{" "}
                {formatDateFR(item.match.date)}
              </p>
              {result(item)}
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Button
                  variant="secondary"
                  className="!text-xs"
                  disabled={busyId === item.id}
                  onClick={() => {
                    setNote("");
                    setReporting(item);
                  }}
                >
                  Signaler une erreur
                </Button>
                <Button
                  className="!text-xs"
                  disabled={busyId === item.id}
                  onClick={() => run(item, () => answerReview(item, connectedPlayer.id, "ok"))}
                >
                  C'est correct
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {reporting && (
        <Modal
          title="Signaler une erreur"
          onClose={() => setReporting(null)}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setReporting(null)}
                disabled={busyId === reporting.id}
              >
                Annuler
              </Button>
              <Button onClick={sendReport} disabled={busyId === reporting.id}>
                {busyId === reporting.id ? "Envoi..." : "Envoyer"}
              </Button>
            </>
          }
        >
          {result(reporting)}
          <label className="block text-xs text-[var(--color-text-dim)] mt-3">
            Quel est le bon score ? (facultatif)
            <input
              type="text"
              value={note}
              maxLength={100}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex. 6-4 au 2e set"
              className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[var(--color-border)] bg-white text-base text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-sky-100 focus:border-sky-300"
            />
          </label>
          <p className="text-[11px] text-[var(--color-text-faint)] mt-2">
            L'administrateur et le coach verront votre signalement et pourront corriger le score.
          </p>
        </Modal>
      )}

      {editing && editing.roundIndex === 0 && (
        <EndMatchModal match={editing.match} onClose={() => setEditing(null)} />
      )}
      {editing && editing.roundIndex > 0 && (
        <RoundModal
          match={editing.match}
          sessionMatches={matches.filter((m) => sessionKeyOf(m) === sessionKeyOf(editing.match))}
          roundIndex={editing.roundIndex}
          scoreOnly={!perms.composeCourts}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
