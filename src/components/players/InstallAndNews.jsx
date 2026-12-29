// ─────────────────────────────────────────────────────────────────────────
// Trois fenêtres affichées à l'ouverture de l'app (29/11/2026), à partir du
// 30/11/2026 à 6h (heure de Paris) :
//
//  1) « Installe Padel Manager sur ton téléphone ! » — tuto adapté au
//     téléphone du joueur (iPhone / Samsung / Xiaomi / Google Pixel / autre
//     Android). Jamais montrée si l'app est déjà installée (ouverte depuis
//     l'écran d'accueil) ni sur ordinateur.
//  2) « Nouveautés » — récap des dernières modifications. Elle s'affiche
//     APRÈS la première (ou directement si le joueur a déjà installé l'app).
//
//  3) « Nouveau : ton calendrier » (29/12/2026) — iPhone et Android (texte
//     adapté : Google Agenda), une seule fois, après les deux autres. Son bouton ouvre directement la
//     synchronisation (CalendarSyncCard.jsx). Note : seenFeatures.calendarSync.
//
// Stockage : Firebase, jamais en local — même principe que CoachIntro.jsx.
// À la fermeture on note sur SA fiche : seenFeatures.installApp / .news20261130
// (une écriture chacune, aucune lecture en plus).
// « Plus tard » ferme la fenêtre d'installation pour cette visite seulement
// (rien n'est enregistré : elle reviendra à la prochaine ouverture).
// Monté une seule fois dans App.tsx, donc actif peu importe l'onglet ouvert.
// ─────────────────────────────────────────────────────────────────────────
import { useState, useRef, useEffect } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { useAppData } from "../../context/AppContext";
import { detectPlatform } from "../../lib/platform";
import { Badge, Button, Modal } from "../ui";
import { CalendarSyncModal } from "./CalendarSyncCard";

// Affichage à partir de demain 6h, heure de Paris (UTC+1 en novembre).
const SHOW_FROM = new Date("2026-11-30T06:00:00+01:00").getTime();
const NEWS_KEY = "news20261130";

const PLATFORMS = [
  { id: "ios", label: "iPhone" },
  { id: "samsung", label: "Samsung" },
  { id: "xiaomi", label: "Xiaomi" },
  { id: "pixel", label: "Pixel" },
  { id: "android", label: "Autre" },
];

function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
  );
}

// Petite icône « Partager » d'iOS (carré + flèche vers le haut).
function ShareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="inline w-[18px] h-[18px] -mt-0.5 text-[#007AFF]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

const Dots = ({ n = 3 }) => <span className="font-bold">{n === 3 ? "⋮" : "☰"}</span>;
const B = ({ children }) => <strong className="text-[var(--color-text)]">{children}</strong>;

function stepsFor(platform) {
  switch (platform) {
    case "ios":
      return [
        <>Ouvre l'app dans <B>Safari</B>.</>,
        <>Touche <B>Partager</B> <ShareIcon /> en bas de l'écran (ou <B>•••</B> puis Partager).</>,
        <>Fais défiler et choisis <B>« Sur l'écran d'accueil »</B>.</>,
        <>Touche <B>Ajouter</B> en haut à droite. C'est fait ✅</>,
      ];
    case "samsung":
      return [
        <>Dans <B>Samsung Internet</B>, touche le menu <Dots n={1} /> en bas à droite.</>,
        <>Choisis <B>« Ajouter la page à »</B>, puis <B>« Écran d'accueil »</B>.</>,
        <>Confirme avec <B>Ajouter</B>. C'est fait ✅</>,
        <>Si tu utilises Chrome : menu <Dots /> → <B>« Installer l'application »</B>.</>,
      ];
    case "xiaomi":
      return [
        <>Dans <B>Chrome</B>, touche le menu <Dots /> en haut à droite.</>,
        <>Choisis <B>« Installer l'application »</B> ou <B>« Ajouter à l'écran d'accueil »</B>.</>,
        <>Confirme avec <B>Installer</B> / <B>Ajouter</B>.</>,
        <>Si rien n'apparaît : Paramètres → Applications → Chrome → Autorisations → active <B>« Créer des raccourcis »</B>.</>,
      ];
    case "pixel":
      return [
        <>Dans <B>Chrome</B>, touche le menu <Dots /> en haut à droite.</>,
        <>Choisis <B>« Installer l'application »</B>.</>,
        <>Confirme avec <B>Installer</B>. L'icône arrive sur ton écran d'accueil ✅</>,
      ];
    default:
      return [
        <>Dans <B>Chrome</B>, touche le menu <Dots /> en haut à droite.</>,
        <>Choisis <B>« Installer l'application »</B> ou <B>« Ajouter à l'écran d'accueil »</B>.</>,
        <>Confirme avec <B>Installer</B> / <B>Ajouter</B> ✅</>,
      ];
  }
}

// Contenu seul (sans Firebase) : réutilisable pour un aperçu visuel.
export function InstallGuide({ platform, onPlatform, onInstallNow }) {
  const steps = stepsFor(platform);
  return (
    <>
      <p className="text-sm text-[var(--color-text)]">
        Plus rapide à ouvrir, en plein écran, avec son icône sur ton écran d'accueil — comme une vraie app.
      </p>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Type de téléphone">
        {PLATFORMS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={p.id === platform}
            onClick={() => onPlatform && onPlatform(p.id)}
            className={
              "px-3 py-1.5 rounded-full text-xs font-semibold border transition " +
              (p.id === platform
                ? "bg-[var(--color-lime)] text-white border-transparent"
                : "bg-white/70 text-[var(--color-text-dim)] border-white/70")
            }
          >
            {p.label}
          </button>
        ))}
      </div>
      {platform === "ios" && (
        <p className="text-xs font-semibold text-[var(--color-text-dim)]">
          Sur iPhone : « Partager » → « Sur l'écran d'accueil »
        </p>
      )}
      <ol className="flex flex-col gap-2">
        {steps.map((s, i) => (
          <li
            key={i}
            className="flex items-start gap-3 p-3 rounded-2xl bg-[var(--color-surface-2)] border border-[var(--color-border)]"
          >
            <span className="shrink-0 w-6 h-6 rounded-full bg-[var(--color-lime)] text-white text-xs font-bold flex items-center justify-center">
              {i + 1}
            </span>
            <span className="text-sm text-[var(--color-text-dim)]">{s}</span>
          </li>
        ))}
      </ol>
      {onInstallNow && platform !== "ios" && (
        <Button className="w-full" onClick={onInstallNow}>
          Installer maintenant
        </Button>
      )}
    </>
  );
}

const NEWS = [
  {
    emoji: "🎨",
    title: "Cartes de match",
    text: "Teintées selon ta réponse, avec des compteurs de présence plus lisibles.",
  },
  {
    emoji: "🏆",
    title: "Top du club",
    text: "Podium avec médailles ; les places 4 à 10 se déplient.",
  },
  {
    emoji: "📋",
    title: "Dernier résultat",
    text: "Bandeau plus compact, avec l'année du match.",
  },
  {
    emoji: "👥",
    title: "Équipe & Mon profil",
    text: "Écrans plus compacts, logos AFT / AFPADEL, historique de niveau visible uniquement par toi.",
  },
  {
    emoji: "💶",
    title: "Comptabilité simplifiée",
    text: "Les remboursements perçus sont regroupés dans un seul bloc cliquable.",
  },
];

export function NewsList() {
  return (
    <ul className="flex flex-col gap-2.5">
      {NEWS.map((item) => (
        <li
          key={item.title}
          className="flex items-start gap-3 p-3 rounded-2xl bg-[var(--color-surface-2)] border border-[var(--color-border)]"
        >
          <span aria-hidden="true" className="text-lg leading-none mt-0.5">
            {item.emoji}
          </span>
          <span className="text-sm text-[var(--color-text-dim)]">
            <strong className="text-[var(--color-text)]">{item.title}</strong> : {item.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function InstallAndNews() {
  const { connectedPlayer, sessionToken } = useAppData();
  const [platform, setPlatform] = useState(() => detectPlatform());
  const [installLater, setInstallLater] = useState(false);
  const [installDone, setInstallDone] = useState(false);
  const [newsDone, setNewsDone] = useState(false);
  // "intro" (annonce) | "sync" (fenêtre de synchronisation) | "done"
  const [calendarStep, setCalendarStep] = useState("intro");
  const saving = useRef({});
  // Sur Android/Chrome : invite d'installation native, quand elle est dispo.
  const deferredPrompt = useRef(null);
  const [canPromptInstall, setCanPromptInstall] = useState(false);

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      deferredPrompt.current = e;
      setCanPromptInstall(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  // Chrome Android cache le modèle du téléphone : on le demande si possible.
  useEffect(() => {
    const uad = navigator.userAgentData;
    if (!uad || !uad.getHighEntropyValues || detectPlatform() !== "android") return;
    uad
      .getHighEntropyValues(["model"])
      .then(({ model }) => {
        if (/^SM-/i.test(model)) setPlatform("samsung");
        else if (/pixel/i.test(model)) setPlatform("pixel");
        else if (/^(M\d{4}|2\d{6,}|Redmi|POCO|MI )/i.test(model)) setPlatform("xiaomi");
      })
      .catch(() => {});
  }, []);

  if (!connectedPlayer) return null;
  if (Date.now() < SHOW_FROM) return null;

  const seen = connectedPlayer.seenFeatures || {};
  const markSeen = (key) => {
    if (saving.current[key]) return;
    saving.current[key] = true;
    updateDoc(doc(db, "players", connectedPlayer.id), { [`seenFeatures.${key}`]: true }).catch((error) => {
      // Pas bloquant : au pire la fenêtre réapparaîtra à la prochaine visite.
      console.error("Impossible d'enregistrer que la fenêtre a été vue :", error);
    });
  };

  const needsInstall = !!platform && !isStandalone() && !seen.installApp && !installDone && !installLater;
  if (needsInstall) {
    const closeInstall = () => {
      setInstallDone(true);
      markSeen("installApp");
    };
    const installNow = async () => {
      const ev = deferredPrompt.current;
      if (!ev) return;
      ev.prompt();
      try {
        const choice = await ev.userChoice;
        if (choice && choice.outcome === "accepted") closeInstall();
      } catch {
        /* sans importance */
      }
    };
    return (
      <Modal
        title="Installe Padel Manager sur ton téléphone ! 📲"
        onClose={() => setInstallLater(true)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setInstallLater(true)}>
              Plus tard
            </Button>
            <Button onClick={closeInstall}>C'est fait / OK</Button>
          </>
        }
      >
        <InstallGuide
          platform={platform}
          onPlatform={setPlatform}
          onInstallNow={canPromptInstall ? installNow : null}
        />
      </Modal>
    );
  }

  if (!seen[NEWS_KEY] && !newsDone) {
    const closeNews = () => {
      setNewsDone(true);
      markSeen(NEWS_KEY);
    };
    return (
      <Modal
        title="Quoi de neuf ? ✨"
        onClose={closeNews}
        footer={<Button onClick={closeNews}>OK, compris</Button>}
      >
        <p className="text-sm text-[var(--color-text)]">
          Voici ce qui a changé ces dernières 24 heures :
        </p>
        <NewsList />
      </Modal>
    );
  }

  if (calendarStep === "sync") {
    return <CalendarSyncModal sessionToken={sessionToken} onClose={() => setCalendarStep("done")} />;
  }

  // iPhone ou Android (null = ordinateur : pas d'annonce).
  const phone = detectPlatform();
  if (phone && !seen.calendarSync && calendarStep === "intro") {
    const ios = phone === "ios";
    const leaveIntro = (nextStep) => {
      setCalendarStep(nextStep);
      markSeen("calendarSync");
    };
    return (
      <Modal
        title={ios ? "Tes matchs dans ton iPhone 📅" : "Tes matchs dans Google Agenda 📅"}
        onClose={() => leaveIntro("done")}
        footer={
          <>
            <Button variant="secondary" onClick={() => leaveIntro("done")}>
              Plus tard
            </Button>
            <Button onClick={() => leaveIntro("sync")}>
              {ios ? "Synchroniser" : "Voir comment faire"}
            </Button>
          </>
        }
      >
        <Badge tone="lime">✨ Nouveau</Badge>
        <p className="text-sm text-[var(--color-text)]">
          {ios ? "Synchronise ton calendrier iPhone" : "Synchronise ton Google Agenda"} : tes matchs
          et les événements s'y ajoutent et se mettent à jour tout seuls.
        </p>
        {!ios && (
          <p className="text-sm text-[var(--color-text)]">
            Il y a quelques étapes à suivre, une seule fois.
          </p>
        )}
        <p className="text-xs text-[var(--color-text-dim)]">
          Tu pourras aussi le faire plus tard : Mon profil → Mon calendrier.
        </p>
      </Modal>
    );
  }

  return null;
}
