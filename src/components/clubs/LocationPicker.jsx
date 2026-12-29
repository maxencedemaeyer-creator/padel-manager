// ─────────────────────────────────────────────────────────────────────────
// Lieu d'un match ou d'un événement ponctuel : soit un club enregistré (son
// adresse suit toute seule), soit une autre adresse.
// `value` a exactement la forme des champs écrits sur le document "matches" :
// { location (texte affiché), locationClubId, locationLat, locationLng }.
// Volontairement pas `clubId` : ce champ-là sert à regrouper les séances et à
// la comptabilité des matchs de saison.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { hasCoords } from "../../lib/mapLinks";
import { useAppData } from "../../context/AppContext";
import { Field, inputClass } from "../ui";
import { AddressField, CheckPlaceLinks } from "./AddressField";

const OTHER = "__other__";

// Valeur de départ, depuis un document existant (ou rien, à la création).
export function initialLocation(match) {
  return {
    location: match?.location || "",
    locationClubId: match?.locationClubId || null,
    locationLat: match?.locationLat ?? null,
    locationLng: match?.locationLng ?? null,
  };
}

export function LocationPicker({ value, onChange }) {
  const { clubs } = useAppData();
  const club = (clubs || []).find((c) => c.id === value.locationClubId);
  const [other, setOther] = useState(!club && Boolean(value.location));
  const selected = club ? club.id : other || !clubs?.length ? OTHER : "";

  const select = (id) => {
    const picked = (clubs || []).find((c) => c.id === id);
    setOther(id === OTHER);
    onChange({
      location: picked?.name || "",
      locationClubId: picked?.id || null,
      locationLat: null, // la position vient de la fiche du club
      locationLng: null,
    });
  };

  const place = club || {
    name: value.location.trim(),
    lat: value.locationLat,
    lng: value.locationLng,
  };

  return (
    <>
      {clubs?.length > 0 && (
        <Field label="Lieu">
          <select
            className={inputClass}
            value={selected}
            onChange={(e) => select(e.target.value)}
            aria-label="Lieu"
          >
            <option value="">Choisir un lieu…</option>
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={OTHER}>Autre adresse…</option>
          </select>
          {club && (
            <p className="text-xs text-[var(--color-text-dim)] mt-2">
              {club.address
                ? `📍 ${club.address}`
                : "Ce club n'a pas encore d'adresse : complète sa fiche dans « Gérer les clubs »."}
            </p>
          )}
        </Field>
      )}
      {selected === OTHER && (
        <AddressField
          label={clubs?.length > 0 ? "Adresse" : "Lieu"}
          address={value.location}
          coords={hasCoords(place) ? place : null}
          keepName
          placeholder="Ex. Restaurant, rue, ville"
          onChange={(location, coords) =>
            onChange({
              location,
              locationClubId: null,
              locationLat: coords?.lat ?? null,
              locationLng: coords?.lng ?? null,
            })
          }
        />
      )}
      {selected === OTHER && value.location.trim() && <CheckPlaceLinks place={place} />}
    </>
  );
}
