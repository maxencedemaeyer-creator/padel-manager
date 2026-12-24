// ─────────────────────────────────────────────────────────────────────────
// « C'est payé » (24/12/2026) — les deux côtés d'un signalement de paiement
// (règles et écritures : lib/paymentClaims.js) :
// - DebtorClaim : chez le joueur qui doit de l'argent (bouton, puis attente) ;
// - ClaimBanner : le petit bandeau sous la dette, chez le créancier.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { useAppData } from "../../context/AppContext";
import { acceptClaim, cancelClaim, declarePaid, refuseClaim } from "../../lib/paymentClaims";
import { logActivity, playerName } from "../../lib/activityLog";
import { formatDateFR } from "../../lib/utils";
import Icon from "../icons/Icon";

const isPending = (item) => item.claim?.status === "pending";
const euros = (items) => `${items.reduce((s, i) => s + i.fee, 0).toLocaleString("fr-FR")} €`;
// « 30 € (2 matchs) » — ou « 15 € (jeu. 3 déc.) » s'il n'y en a qu'un.
const describe = (items) =>
  `${euros(items)} (${items.length > 1 ? `${items.length} matchs` : formatDateFR(items[0].date)})`;

function useClaimAction() {
  const [saving, setSaving] = useState(false);
  const run = async (action, summary) => {
    setSaving(true);
    try {
      await action();
      logActivity("payment", summary);
      return true;
    } catch (error) {
      alert("Erreur : " + error.message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  return [saving, run];
}

const PRIMARY =
  "px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors";
const SECONDARY =
  "px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:border-slate-300 disabled:opacity-50 transition-colors";

// `items` : dettes du joueur connecté, toutes envers les mêmes créanciers
// possibles. `creditorIds` : un seul si la dette est attribuée, sinon tous
// les créanciers de la session (le joueur indique alors à qui il a payé).
export function DebtorClaim({ items, creditorIds }) {
  const { players } = useAppData();
  const [choosing, setChoosing] = useState(false);
  const [saving, run] = useClaimAction();

  const pending = items.filter(isPending);
  const open = items.filter((i) => !isPending(i));
  const refused = open.filter((i) => i.claim?.status === "refused");
  const me = playerName(players, items[0].playerId);
  const recipients = (creditorIds || []).filter((id) => id !== items[0].playerId);

  const declare = async (toId) => {
    const ok = await run(
      () => declarePaid(open, toId),
      `${me} indique avoir payé ${describe(open)} à ${playerName(players, toId)}`
    );
    if (ok) setChoosing(false);
  };

  return (
    <div className="flex flex-col gap-2 px-3.5 py-2.5 border-t border-slate-100">
      {pending.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="flex-1 min-w-[10rem] text-xs text-sky-700">
            Vous avez indiqué avoir payé {describe(pending)} — en attente de validation par{" "}
            {playerName(players, pending[0].claim.toId)}.
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              run(() => cancelClaim(pending), `${me} annule son signalement de paiement — ${describe(pending)}`)
            }
            className={SECONDARY}
          >
            Annuler
          </button>
        </div>
      )}
      {refused.length > 0 && (
        <p className="text-xs text-rose-600">
          {playerName(players, refused[0].claim.toId)} indique ne pas avoir reçu{" "}
          {describe(refused)}.
        </p>
      )}
      {open.length > 0 && recipients.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {!choosing ? (
            <button type="button" onClick={() => setChoosing(true)} className={PRIMARY}>
              C'est payé{open.length > 1 ? ` (${open.length} matchs)` : ""}
            </button>
          ) : (
            <>
              <span className="text-xs text-slate-500 mr-1">
                {recipients.length > 1
                  ? `À qui avez-vous payé ${euros(open)} ?`
                  : `Vous avez payé ${euros(open)} à ${playerName(players, recipients[0])} ?`}
              </span>
              {recipients.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={saving}
                  onClick={() => declare(id)}
                  className={PRIMARY}
                >
                  {recipients.length > 1 ? playerName(players, id) : "Confirmer"}
                </button>
              ))}
              <button
                type="button"
                disabled={saving}
                onClick={() => setChoosing(false)}
                className="px-2 py-1.5 text-slate-400 hover:text-slate-600 text-xs font-medium disabled:opacity-50"
              >
                Annuler
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// `items` : dettes d'un même joueur envers `creditorId`. `canAnswer` : la
// personne qui regarde est ce créancier (sinon, simple information).
export function ClaimBanner({ items, creditorId, canAnswer }) {
  const { players } = useAppData();
  const [saving, run] = useClaimAction();
  const pending = items.filter(isPending);
  if (pending.length === 0) return null;

  const debtor = playerName(players, pending[0].playerId);
  const creditor = playerName(players, creditorId);

  return (
    <div className="flex items-center gap-2 flex-wrap px-3.5 py-2.5 bg-sky-50 border-t border-sky-200/70">
      <Icon.Coin className="w-4 h-4 text-sky-600 shrink-0" />
      <span className="flex-1 min-w-[10rem] text-xs font-medium text-sky-800">
        {debtor} a indiqué avoir payé {describe(pending)}.
        {!canAnswer && ` En attente de validation par ${creditor}.`}
      </span>
      {canAnswer && (
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              run(
                () => acceptClaim(pending, creditorId),
                `${creditor} confirme le paiement de ${debtor} — ${describe(pending)}`
              )
            }
            className={PRIMARY}
          >
            {saving ? "…" : "Valider"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              run(
                () => refuseClaim(pending, creditorId),
                `${creditor} indique ne pas avoir reçu le paiement de ${debtor} — ${describe(pending)}`
              )
            }
            className={SECONDARY}
          >
            Pas reçu
          </button>
        </span>
      )}
    </div>
  );
}
