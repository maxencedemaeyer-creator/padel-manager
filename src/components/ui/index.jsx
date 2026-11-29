// ─────────────────────────────────────────────────────────────────────────
// Petits composants UI réutilisables : Badge, Button, Card, Modal, Field,
// inputClass, Spinner, EmptyState. Le "design system" minimal de l'app.
// ─────────────────────────────────────────────────────────────────────────
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";
import Icon from "../icons/Icon";

export function Badge({ children, tone = "neutral", className = "" }) {
  const tones = {
    neutral: "bg-[var(--color-surface-2)] text-[var(--color-text-dim)] border-[var(--color-border)]",
    paid: "bg-[#E1F6EA] text-[#0A7A3D] border-[#B7E6C9]",
    unpaid: "bg-[#FFF3D6] text-[#8A5A00] border-[#F0DBA0]",
    lime: "bg-[#E0ECFF] text-[#1D4ED8] border-[#BCD3FA]",
    blue: "bg-[#E0F2FE] text-[#0369A1] border-[#B9E0F7]",
    danger: "bg-[#FEE4E2] text-[#B42318] border-[#F7BDB8]",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold border whitespace-nowrap",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Button({ children, variant = "primary", className = "", ...rest }) {
  const variants = {
    primary:
      "bg-[var(--color-lime)] border border-[var(--color-lime)] text-white hover:bg-[var(--color-lime-dim)] active:scale-[0.98]",
    secondary:
      "bg-white text-[var(--color-text)] border border-[#C3CFDC] hover:bg-[var(--color-surface-2)] active:scale-[0.98]",
    ghost: "text-[var(--color-text-dim)] hover:text-[var(--color-text)]",
    danger: "bg-[#FEE4E2] text-[#B42318] border border-[#F7BDB8]",
  };
  return (
    <button
      className={cn(
        "px-4 py-3 rounded-lg font-semibold text-sm transition-all disabled:opacity-40 disabled:pointer-events-none",
        variants[variant],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = "" }) {
  return (
    <div
      className={cn(
        "bg-white border border-[var(--color-border)] rounded-[10px]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide = false }) {
  const content = (
    // (19/10/2026) Compatibilité téléphones : "pm-modal-overlay" et
    // "pm-modal-h" (voir src/index.css) gardent la fenêtre dans la zone
    // VRAIMENT visible de l'écran (barre d'adresse Safari/Chrome, encoche,
    // barre d'accueil de l'iPhone) : les boutons du bas restent accessibles.
    <div className="pm-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F2A47]/60 overflow-y-auto overscroll-contain pm-fade">
      <div
        className={cn(
          "pm-modal-h relative w-full flex flex-col bg-white border border-[var(--color-border)] rounded-xl shadow-2xl overflow-hidden pm-rise",
          wide ? "max-w-lg" : "max-w-sm"
        )}
      >
        <div className="p-4 border-b border-[var(--color-border)] flex justify-between items-center bg-[var(--color-surface-2)] shrink-0">
          <h3 className="pm-display font-bold text-lg text-[var(--color-text)]">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Fermer"
            className="p-2.5 rounded-full bg-white border border-[#C3CFDC] text-[var(--color-text-dim)] hover:text-[var(--color-text)] shrink-0"
          >
            <Icon.X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto space-y-3 flex-1 pm-scroll-visible">{children}</div>
        {footer && (
          <div className="p-4 border-t border-[var(--color-border)] bg-[var(--color-surface-2)] flex justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
  // Portail : la fenêtre est attachée directement à <body>, donc jamais
  // affectée par un parent (transform, filtre, overflow...) qui casserait
  // son positionnement "fixed".
  return createPortal(content, document.body);
}

export function Field({ label, children }) {
  return (
    <div className="mb-4">
      <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--color-text-faint)] mb-1.5">
        {label}
      </label>
      {children}
    </div>
  );
}

export const inputClass =
  "w-full px-4 py-3 rounded-lg bg-white border border-[#C3CFDC] text-[var(--color-text)] placeholder-[var(--color-text-faint)] focus:outline-none focus:border-[var(--color-blue)]/40 focus:ring-4 focus:ring-[var(--color-blue)]/10 transition-shadow text-sm";

export function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <Icon.Ball className="w-8 h-8 text-[var(--color-lime)] pm-pulse" />
    </div>
  );
}

// Écran/bloc de chargement avec une balle de padel qui rebondit. Réservé à
// 3 endroits précis de l'app (voir App.tsx et AuthGate.jsx) : l'ouverture,
// juste après la connexion par code PIN, et l'entrée dans le Game Center —
// pour transformer ces 3 attentes réelles (connexion Firebase, premières
// données, chargement du Game Center) en une pause courte et agréable au
// lieu d'un simple indicateur qui tourne. Le Spinner ci-dessus reste utilisé
// partout ailleurs dans l'app (attentes ponctuelles à l'intérieur des jeux,
// etc.) : ne pas le remplacer partout par celui-ci.
//
// fullScreen=true (ouverture, après le code PIN) : prend tout l'écran, avec
// le même fond dégradé que le reste de l'app (pm-root).
// fullScreen=false (Game Center) : occupe seulement la zone de contenu,
// sous l'en-tête et au-dessus de la barre de navigation, qui restent
// visibles pendant le chargement.
export function BounceLoader({ label = "Chargement...", fullScreen = false }) {
  const content = (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-col items-center">
        <Icon.Ball className="w-9 h-9 text-[var(--color-lime)] pm-bounce" />
        <div className="w-7 h-2 rounded-full bg-[var(--color-text)]/20 pm-bounce-shadow mt-2" />
      </div>
      {label && (
        <p className="text-xs font-semibold text-[var(--color-text-dim)] tracking-wide">
          {label}
        </p>
      )}
    </div>
  );

  if (!fullScreen) {
    return <div className="flex items-center justify-center py-20">{content}</div>;
  }

  return (
    <div className="pm-root min-h-screen flex items-center justify-center px-6">{content}</div>
  );
}

// Interrupteur type "réglages iPhone" — utilisé pour les options on/off de
// l'app (ex. activer le Fun Center pour tous, dans l'onglet Administration).
export function Switch({ checked = false, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange && onChange(!checked)}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50",
        checked ? "bg-[var(--color-lime)]" : "bg-[#C3CFDC]"
      )}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-200",
          checked ? "translate-x-6" : "translate-x-1"
        )}
      />
    </button>
  );
}

export function EmptyState({ icon, title, subtitle }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 bg-white border border-[var(--color-border)] rounded-[10px]">
      <div className="w-14 h-14 rounded-xl bg-[var(--color-surface-2)] border border-[var(--color-border)] flex items-center justify-center mb-4 text-[var(--color-text-faint)]">
        {icon}
      </div>
      <p className="font-semibold text-[var(--color-text)] mb-1">{title}</p>
      {subtitle && (
        <p className="text-sm text-[var(--color-text-dim)] max-w-xs">{subtitle}</p>
      )}
    </div>
  );
}
