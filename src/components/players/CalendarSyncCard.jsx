// ─────────────────────────────────────────────────────────────────────────
// Carte « Mon calendrier » (Mon profil, 29/12/2026) + sa fenêtre : abonne le
// calendrier du téléphone aux matchs du joueur. L'adresse est personnelle et
// fournie par le serveur (api/calendar.js), seulement à l'ouverture de la
// fenêtre. Aucune lecture Firebase ici.
// ─────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { cn } from "../../lib/utils";
import Icon from "../icons/Icon";
import { Button, Card, Modal, inputClass } from "../ui";
import { detectPlatform } from "../../lib/platform";

const B = ({ children }) => <strong className="text-[var(--color-text)]">{children}</strong>;

function Steps({ items }) {
  return (
    <ol className="flex flex-col gap-2">
      {items.map((item, i) => (
        <li
          key={i}
          className="flex items-start gap-3 p-3 rounded-2xl bg-[var(--color-surface-2)] border border-[var(--color-border)]"
        >
          <span className="shrink-0 w-6 h-6 rounded-full bg-[var(--color-lime)] text-white text-xs font-bold flex items-center justify-center">
            {i + 1}
          </span>
          <span className="text-sm text-[var(--color-text-dim)]">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function CopyLink({ url }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("Copie ce lien :", url);
    }
  };
  return (
    <div className="flex gap-2">
      <input
        readOnly
        value={url}
        aria-label="Lien de mon calendrier"
        onFocus={(e) => e.target.select()}
        className={cn(inputClass, "min-w-0 text-xs")}
      />
      <Button variant="secondary" className="shrink-0" onClick={copy}>
        {copied ? "Copié ✓" : "Copier"}
      </Button>
    </div>
  );
}

export function CalendarSyncModal({ sessionToken, onClose }) {
  const [token, setToken] = useState(null);
  const [error, setError] = useState(null);
  const platform = detectPlatform();
  const android = platform !== null && platform !== "ios";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actingToken: sessionToken }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.ok) setToken(data.token);
        else setError(data.error || "Lien indisponible.");
      })
      .catch(() => {
        if (!cancelled) setError("Le serveur n'a pas répondu. Réessaie dans un instant.");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionToken]);

  const path = `${window.location.host}/api/calendar?t=${token}`;

  return (
    <Modal title="Mes matchs dans mon calendrier 📅" onClose={onClose}>
      <p className="text-sm text-[var(--color-text)]">
        Tes matchs et les événements s'ajoutent à ton calendrier, puis se mettent à jour tout seuls. Il
        commence aujourd'hui, et les matchs joués ensuite y restent.
      </p>
      <ul className="flex flex-col gap-1 text-sm text-[var(--color-text-dim)]">
        <li>🎾 <B>Présent</B> : le match est dans ton calendrier.</li>
        <li>❓ <B>Pas encore répondu</B> : il y est aussi, « à confirmer ».</li>
        <li>✕ <B>Absent</B> : il disparaît.</li>
      </ul>
      <p className="text-xs text-[var(--color-text-dim)]">
        Déjà synchronisé ? Pas besoin de recommencer. Si tu le refais, supprime d'abord l'ancien
        calendrier « Padel Manager », sinon tes matchs apparaîtront en double.
      </p>
      {error ? (
        <p className="text-sm font-semibold text-rose-600">{error}</p>
      ) : !token ? (
        <p className="text-sm text-[var(--color-text-dim)]">Préparation de ton lien…</p>
      ) : android ? (
        <>
          <Steps
            items={[
              <>Copie ton lien ci-dessous.</>,
              <>Dans <B>Chrome</B>, ouvre <B>calendar.google.com</B>, puis menu <B>⋮</B> → <B>« Version pour ordinateur »</B>.</>,
              <>À côté de « Autres agendas » : <B>+</B> → <B>« À partir de l'URL »</B>. Colle ton lien et valide.</>,
              <>Tes matchs arrivent ensuite dans l'app <B>Google Agenda</B>.</>,
            ]}
          />
          <p className="text-xs text-[var(--color-text-dim)]">
            Ça coince sur ton téléphone ? Fais ces étapes une seule fois sur un ordinateur, avec le
            même compte Google. Google met souvent 12 à 24 h à afficher un changement.
          </p>
          <CopyLink url={`https://${path}`} />
        </>
      ) : (
        <>
          <a
            href={`webcal://${path}`}
            className="block w-full text-center px-4 py-3 rounded-2xl font-semibold text-sm bg-[var(--color-lime)] text-white active:scale-[0.98] transition-all"
          >
            Ajouter à mon calendrier
          </a>
          <Steps
            items={[
              <>Touche le bouton vert, puis <B>S'abonner</B>.</>,
              <>Touche <B>Ajouter</B> (ou <B>OK</B>). C'est fait ✅</>,
            ]}
          />
          <p className="text-xs text-[var(--color-text-dim)]">
            Rien ne s'ouvre ? Copie ton lien, puis dans l'app Calendrier : <B>Calendriers</B> →{" "}
            <B>Ajouter un calendrier</B> → <B>Ajouter un calendrier avec abonnement</B>.
          </p>
          <CopyLink url={`https://${path}`} />
        </>
      )}
      <p className="text-xs text-[var(--color-text-dim)]">
        Ton téléphone choisit quand il se met à jour : un changement peut mettre quelques heures à
        apparaître. Ta présence se donne toujours dans l'app. Ce lien est personnel, ne le partage
        pas.
      </p>
    </Modal>
  );
}

export function CalendarSyncCard({ sessionToken }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <h3 className="pm-display font-bold text-lg text-white mb-3">Mon calendrier</h3>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block w-full text-left mb-6 active:scale-[0.99] transition-transform"
      >
        <Card className="p-5 flex items-center gap-3">
          <Icon.Calendar className="w-6 h-6 shrink-0 text-[var(--color-lime)]" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold">Ajouter mes matchs à mon calendrier</span>
            <span className="block text-xs text-[var(--color-text-dim)] mt-0.5">
              iPhone, Mac ou Google Agenda, mis à jour tout seul.
            </span>
          </span>
          <Icon.Chevron className="w-4 h-4 text-[var(--color-text-faint)] shrink-0" />
        </Card>
      </button>
      {open && <CalendarSyncModal sessionToken={sessionToken} onClose={() => setOpen(false)} />}
    </>
  );
}
