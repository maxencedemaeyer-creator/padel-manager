// ─────────────────────────────────────────────────────────────────────────
// Champ d'adresse avec recherche (bouton « Chercher ») : on choisit la bonne
// adresse dans la liste, sa position GPS est retenue avec. Utilisé par la fiche
// club et par le lieu d'un match / événement ponctuel (LocationPicker.jsx).
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { cn } from "../../lib/utils";
import { searchAddress } from "../../lib/geocode";
import { googleMapsUrl, wazeUrl } from "../../lib/mapLinks";
import { Button, Field, inputClass } from "../ui";

const mapLinkClass =
  "flex-1 text-center px-3 py-2.5 rounded-2xl text-xs font-semibold bg-white/90 border border-white/70 shadow-sm active:scale-[0.98] transition-all";

// Boutons pour contrôler un lieu avant d'enregistrer.
export function CheckPlaceLinks({ place }) {
  return (
    <Field label="Vérifier le lieu">
      <div className="flex gap-2">
        <a href={wazeUrl(place)} target="_blank" rel="noreferrer" className={mapLinkClass}>
          🚗 Waze
        </a>
        <a href={googleMapsUrl(place)} target="_blank" rel="noreferrer" className={mapLinkClass}>
          🗺️ Google Maps
        </a>
      </div>
    </Field>
  );
}

// `coords` : { lat, lng } ou null. `onChange(texte, coords)`.
// `keepName` : garde aussi le nom du lieu trouvé (« Resto X, Rue… ») dans le texte.
export function AddressField({
  label = "Adresse",
  address,
  coords,
  onChange,
  keepName = false,
  placeholder = "Rue, numéro, ville",
}) {
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null); // null = pas encore cherché
  const [error, setError] = useState(null);

  const type = (value) => {
    onChange(value, null); // la position ne correspond plus au texte
    setResults(null);
    setError(null);
  };

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      setResults(await searchAddress(address.trim()));
    } catch {
      setError("La recherche ne répond pas. Tu peux enregistrer l'adresse telle quelle.");
    } finally {
      setSearching(false);
    }
  };

  const pick = (r) => {
    const text = keepName && r.name ? `${r.name}, ${r.address}` : r.address;
    onChange(text, { lat: r.lat, lng: r.lng });
    setResults(null);
  };

  return (
    <Field label={label}>
      <div className="flex gap-2">
        <input
          className={cn(inputClass, "min-w-0")}
          value={address}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && address.trim() && !searching) search();
          }}
          placeholder={placeholder}
        />
        <Button
          variant="secondary"
          className="shrink-0"
          onClick={search}
          disabled={searching || !address.trim()}
        >
          {searching ? "..." : "Chercher"}
        </Button>
      </div>
      {results && results.length > 0 && (
        <div className="flex flex-col gap-1.5 mt-2">
          <p className="text-xs font-semibold text-[var(--color-text-dim)]">
            Touche la bonne adresse :
          </p>
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => pick(r)}
              className="w-full text-left p-3 rounded-2xl bg-white border border-[var(--color-border)] active:scale-[0.99] transition-all"
            >
              {r.name && <span className="block text-sm font-bold">{r.name}</span>}
              <span className="block text-sm">📍 {r.address}</span>
            </button>
          ))}
          <p className="text-[10px] text-[var(--color-text-faint)]">© OpenStreetMap</p>
        </div>
      )}
      {results && results.length === 0 && (
        <p className="text-xs font-semibold text-amber-700 mt-2">
          Aucune adresse trouvée. Essaie avec la rue, le numéro et la ville.
        </p>
      )}
      {error && <p className="text-xs font-semibold text-rose-600 mt-2">{error}</p>}
      {address.trim() && !results && !error && (
        <p
          className={cn("text-xs font-semibold mt-2", coords ? "text-emerald-700" : "text-amber-700")}
        >
          {coords
            ? "✓ Position exacte enregistrée avec l'adresse."
            : "Touche « Chercher » pour fixer la position exacte."}
        </p>
      )}
    </Field>
  );
}
