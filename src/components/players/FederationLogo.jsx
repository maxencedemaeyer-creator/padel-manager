// ─────────────────────────────────────────────────────────────────────────
// Logos des fédérations (AFT, AFP / AFPADEL). Rendu seulement si le joueur a
// indiqué sa fédération (valeurs : "AFP", "AFT", "AFP + AFT"; "Aucune" ou
// vide = rien).
// ─────────────────────────────────────────────────────────────────────────
const LOGOS = {
  AFT: { src: "/federations/aft.png", label: "AFT" },
  AFP: { src: "/federations/afp.png", label: "AFPADEL" },
};

export function federationKeys(federation) {
  return Object.keys(LOGOS).filter((k) => (federation || "").includes(k));
}

export function FederationLogos({ federation, size = 12, className = "" }) {
  const keys = federationKeys(federation);
  if (keys.length === 0) return null;
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`}>
      {keys.map((k) => (
        <img
          key={k}
          src={LOGOS[k].src}
          alt={LOGOS[k].label}
          title={LOGOS[k].label}
          width={size}
          height={size}
          style={{ width: size, height: size }}
          className="object-contain"
          draggable={false}
        />
      ))}
    </span>
  );
}
