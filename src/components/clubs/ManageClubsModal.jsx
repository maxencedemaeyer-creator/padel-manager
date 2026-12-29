// ─────────────────────────────────────────────────────────────────────────
// Gestion des clubs (admin et coach) — liste, puis une fiche par club : nom,
// adresse précise avec position GPS, infos pratiques, logo.
// L'adresse et les infos alimentent le calendrier des joueurs (lieu cliquable,
// liens Waze / Google Maps, voir api/_calendarFeed.js). Les clubs sont aussi
// sélectionnables depuis "Créer un abonnement" (CreateSeasonModal.jsx).
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { collection, addDoc, doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../../firebase";
import { cn } from "../../lib/utils";
import { notifyCalendars } from "../../lib/activityLog";
import { searchAddress } from "../../lib/geocode";
import { googleMapsUrl, hasCoords, wazeUrl } from "../../lib/mapLinks";
import { useAppData } from "../../context/AppContext";
import Icon from "../icons/Icon";
import { Modal, Field, Button, inputClass, EmptyState } from "../ui";

const mapLinkClass =
  "flex-1 text-center px-3 py-2.5 rounded-2xl text-xs font-semibold bg-white/90 border border-white/70 shadow-sm active:scale-[0.98] transition-all";

// Fiche d'un club (création sans `club`).
function ClubPageModal({ club = null, onClose }) {
  const [name, setName] = useState(club?.name || "");
  const [address, setAddress] = useState(club?.address || "");
  const [coords, setCoords] = useState(hasCoords(club) ? { lat: club.lat, lng: club.lng } : null);
  const [info, setInfo] = useState(club?.info || "");
  const [logoUrl, setLogoUrl] = useState(club?.logoUrl || "");
  const [saving, setSaving] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null); // null = pas encore cherché
  const [searchError, setSearchError] = useState(null);

  const changeAddress = (value) => {
    setAddress(value);
    setCoords(null); // la position ne correspond plus au texte
    setResults(null);
    setSearchError(null);
  };

  const search = async () => {
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await searchAddress(address.trim()));
    } catch {
      setSearchError("La recherche ne répond pas. Tu peux enregistrer l'adresse telle quelle.");
    } finally {
      setSearching(false);
    }
  };

  const pick = (result) => {
    setAddress(result.address);
    setCoords({ lat: result.lat, lng: result.lng });
    setResults(null);
  };

  const submit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        address: address.trim() || null,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        info: info.trim() || null,
        logoUrl: logoUrl.trim() || null,
      };
      if (club) {
        await updateDoc(doc(db, "clubs", club.id), payload);
      } else {
        await addDoc(collection(db, "clubs"), { ...payload, createdAt: serverTimestamp() });
      }
      notifyCalendars();
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
      setSaving(false);
    }
  };

  const place = { name: name.trim(), address: address.trim(), ...coords };

  return (
    <Modal
      title={club ? club.name : "Nouveau club"}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={saving || !name.trim()}>
            {saving ? "Enregistrement..." : club ? "Enregistrer" : "Ajouter le club"}
          </Button>
        </>
      }
    >
      <Field label="Nom du club">
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex. Padel Club Bruxelles"
        />
      </Field>

      <Field label="Adresse">
        <div className="flex gap-2">
          <input
            className={cn(inputClass, "min-w-0")}
            value={address}
            onChange={(e) => changeAddress(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && address.trim() && !searching) search();
            }}
            placeholder="Rue, numéro, ville"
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
        {searchError && <p className="text-xs font-semibold text-rose-600 mt-2">{searchError}</p>}
        {address.trim() && !results && (
          <p
            className={cn(
              "text-xs font-semibold mt-2",
              coords ? "text-emerald-700" : "text-amber-700"
            )}
          >
            {coords
              ? "✓ Position exacte enregistrée avec l'adresse."
              : "Touche « Chercher » pour fixer la position exacte."}
          </p>
        )}
      </Field>

      {address.trim() && (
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
      )}

      <Field label="Infos pratiques (optionnel)">
        <textarea
          className={cn(inputClass, "resize-none")}
          rows={2}
          maxLength={300}
          value={info}
          onChange={(e) => setInfo(e.target.value)}
          placeholder="Ex. Parking derrière le club, entrée par le bar"
        />
      </Field>
      <Field label="Logo — URL (optionnel)">
        <input
          className={inputClass}
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://..."
        />
      </Field>
      <p className="text-xs text-[var(--color-text-dim)]">
        L'adresse et les infos pratiques apparaissent dans le calendrier des joueurs, avec les liens
        Waze et Google Maps.
      </p>
    </Modal>
  );
}

export function ManageClubsModal({ onClose }) {
  const { clubs } = useAppData();
  // null (liste) | "new" | club
  const [opened, setOpened] = useState(null);
  const list = clubs || [];

  if (opened) {
    return (
      <ClubPageModal club={opened === "new" ? null : opened} onClose={() => setOpened(null)} />
    );
  }

  return (
    <Modal title="Gérer les clubs" onClose={onClose} wide>
      <Button className="w-full mb-3" onClick={() => setOpened("new")}>
        <span className="flex items-center justify-center gap-1.5">
          <Icon.Plus className="w-4 h-4" /> Ajouter un club
        </span>
      </Button>

      {list.length === 0 ? (
        <EmptyState
          icon={<Icon.Shield className="w-6 h-6" />}
          title="Aucun club enregistré"
          subtitle="Ajoutez un club pour pouvoir le choisir lors de la génération d'un abonnement."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {list.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setOpened(c)}
              className="w-full flex items-center gap-3 p-3 rounded-2xl text-left bg-[var(--color-surface-2)] border border-[var(--color-border)] active:scale-[0.99] transition-all"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold truncate">{c.name}</span>
                <span
                  className={cn(
                    "block text-[11px] truncate",
                    hasCoords(c) ? "text-[var(--color-text-dim)]" : "text-amber-700 font-semibold"
                  )}
                >
                  {!c.address
                    ? "Adresse à compléter"
                    : hasCoords(c)
                    ? `📍 ${c.address}`
                    : `${c.address} · position à fixer`}
                </span>
              </span>
              <Icon.Chevron className="w-4 h-4 shrink-0 text-[var(--color-text-faint)]" />
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
