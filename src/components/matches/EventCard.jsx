// ─────────────────────────────────────────────────────────────────────────
// Événements ponctuels (soirée, repas…) — bouton « + » de l'onglet Matchs :
// fenêtre de choix, formulaire de création / modification, et carte dorée avec
// le même système de présences que les matchs.
//
// Un événement est un document de la collection "matches" avec
// `type: "Événement"` : mêmes champs de présence qu'un match, mais ni terrain,
// ni score, ni tarif. Il est séparé des matchs dans App.tsx (`events`), donc
// jamais vu par la compta, les stats ou le niveau.
// ─────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { cn, formatDateFR, formatTimeFR, todayISO } from "../../lib/utils";
import { EVENT_TYPE, getMatchTiming, hasPresence } from "../../lib/matchLogic";
import { getAvailabilityGroups } from "../../lib/availability";
import { logActivity, matchLabel } from "../../lib/activityLog";
import { useAppData } from "../../context/AppContext";
import Icon from "../icons/Icon";
import { Button, Card, Field, Modal, Switch, inputClass } from "../ui";
import { AvailabilityButtons, InvitePlayersModal, ManagePresenceModal } from "./Availability";
import { OneOffInfo, OneOffPill, ResponsesModal, useAnsweredCardClass } from "./SessionCard";

const CREATE_CHOICES = [
  {
    id: "match",
    emoji: "🎾",
    label: "Un match ponctuel",
    desc: "4 joueurs, un terrain et un score, en dehors de la saison.",
  },
  {
    id: "event",
    emoji: "🎉",
    label: "Un événement ponctuel",
    desc: "Soirée, repas… avec les présences de l'équipe.",
  },
];

// Première fenêtre du bouton « + ».
export function CreateChoiceModal({ onPick, onClose }) {
  return (
    <Modal title="Que voulez-vous créer ?" onClose={onClose}>
      {CREATE_CHOICES.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onPick(c.id)}
          className="w-full flex items-center gap-3 p-3.5 rounded-2xl text-left bg-white border border-[var(--color-border)] hover:border-amber-400 active:scale-[0.98] transition-all"
        >
          <span className="text-2xl leading-none shrink-0" aria-hidden="true">
            {c.emoji}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold">{c.label}</span>
            <span className="block text-xs text-[var(--color-text-dim)] mt-0.5">{c.desc}</span>
          </span>
          <Icon.Chevron className="w-4 h-4 shrink-0 text-[var(--color-text-faint)]" />
        </button>
      ))}
      <p className="text-xs text-[var(--color-text-dim)]">
        Ni l'un ni l'autre n'est pris en compte dans la comptabilité.
      </p>
    </Modal>
  );
}

// Création (sans `event`) ou modification d'un événement.
export function EventFormModal({ event = null, onClose }) {
  const [title, setTitle] = useState(event?.title || "");
  const [date, setDate] = useState(event?.date || todayISO());
  const [time, setTime] = useState(event?.time || "20:00");
  const [location, setLocation] = useState(event?.location || "");
  const [note, setNote] = useState(event?.note || "");
  const [presenceEnabled, setPresenceEnabled] = useState(event ? hasPresence(event) : true);
  const [saving, setSaving] = useState(false);

  const canSubmit = Boolean(title.trim() && date && time);
  // Comme pour un match : à une autre date, les réponses ne valent plus rien.
  const resetsAnswers =
    Boolean(event) && date !== event.date && Object.keys(event.availability || {}).length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    const data = {
      title: title.trim(),
      date,
      time,
      location: location.trim(),
      note: note.trim(),
      presenceEnabled,
    };
    try {
      if (event) {
        await updateDoc(doc(db, "matches", event.id), {
          ...data,
          ...(resetsAnswers ? { availability: {} } : {}),
        });
        logActivity("match", `Événement modifié — ${matchLabel(data)}`);
      } else {
        await addDoc(collection(db, "matches"), {
          ...data,
          type: EVENT_TYPE,
          participants: [],
          createdAt: serverTimestamp(),
        });
        logActivity("match", `Événement créé — ${matchLabel(data)}`);
      }
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      title={event ? "Modifier l'événement" : "Nouvel événement ponctuel"}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={!canSubmit || saving}>
            {saving ? "Enregistrement..." : event ? "Enregistrer" : "Créer l'événement"}
          </Button>
        </>
      }
    >
      <Field label="Nom de l'événement">
        <input
          className={inputClass}
          value={title}
          maxLength={60}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex. Soirée d'équipe"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <input
            type="date"
            className={inputClass}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="Heure">
          <input
            type="time"
            className={inputClass}
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Lieu">
        <input
          className={inputClass}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Ex. Restaurant, adresse…"
        />
      </Field>
      <Field label="Infos (optionnel)">
        <textarea
          className={cn(inputClass, "resize-none")}
          rows={2}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ex. Chacun apporte quelque chose à boire"
        />
      </Field>
      <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/85 border border-white/70">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold">Demander les présences</p>
          <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
            {presenceEnabled
              ? "Chacun répond Présent / Absent / Je ne sais pas."
              : "Simple rappel dans l'agenda : personne n'a à répondre."}
          </p>
        </div>
        <Switch checked={presenceEnabled} onChange={setPresenceEnabled} disabled={saving} />
      </div>
      {resetsAnswers && (
        <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
          ⚠️ L'événement change de date : les présences déjà données seront remises à zéro.
        </p>
      )}
      <p className="text-xs text-[var(--color-text-dim)]">
        Toute l'équipe voit l'événement dès sa création. Un événement n'a ni score ni paiement : il
        n'affecte ni la comptabilité ni les statistiques.
      </p>
    </Modal>
  );
}

function DeleteEventModal({ event, onClose }) {
  const [deleting, setDeleting] = useState(false);
  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "matches", event.id));
      logActivity("match", `Événement supprimé — ${matchLabel(event)}`);
      onClose();
    } catch (error) {
      alert("Erreur Firestore : " + error.message);
      setDeleting(false);
    }
  };
  return (
    <Modal
      title="Supprimer cet événement ?"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={deleting}>
            Annuler
          </Button>
          <Button variant="danger" onClick={confirmDelete} disabled={deleting}>
            {deleting ? "Suppression..." : "Supprimer définitivement"}
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--color-text-dim)]">
        « {event.title} » du {formatDateFR(event.date)} et toutes les réponses de présence seront
        définitivement supprimés.
      </p>
    </Modal>
  );
}

export function EventCard({ event, now }) {
  const { perms, players, connectedPlayer } = useAppData();
  const [statusSlot, setStatusSlot] = useState(null);
  // null | "menu" | "edit" | "delete" | "responses" | "presence" | "invite"
  const [modal, setModal] = useState(null);
  const close = () => setModal(null);
  const session = [event];
  const cardClass = useAnsweredCardClass(session);
  const withPresence = hasPresence(event);
  const hasAnswered = withPresence && Boolean(
    getAvailabilityGroups(session, players).availability[connectedPlayer.id]
  );
  const started = getMatchTiming(event, now) !== "upcoming";
  // Comme pour un match : présences d'un événement passé = admin seulement.
  const canEditPresences = withPresence && perms.manageSession && (perms.editPastPresences || !started);

  const actions = [
    { id: "responses", icon: Icon.Check, label: "Voir les réponses", show: withPresence },
    { id: "presence", icon: Icon.Users, label: "Modifier une présence", show: canEditPresences },
    {
      id: "invite",
      icon: Icon.Plus,
      label: "Convoquer un joueur occasionnel",
      show: canEditPresences && players.some((p) => p.isOccasional),
    },
    { id: "edit", icon: Icon.Edit, label: "Modifier l'événement", show: perms.editMatchSettings },
    {
      id: "delete",
      icon: Icon.Trash,
      label: "Supprimer l'événement",
      show: perms.deleteMatch,
      danger: true,
    },
  ].filter((a) => a.show);

  return (
    <Card className={cn("p-4 pm-rise", cardClass)}>
      <div className="flex items-start justify-between gap-2 mb-1">
        <p className="pm-display font-bold text-base break-words min-w-0">🎉 {event.title}</p>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasAnswered && <span ref={setStatusSlot} className="flex items-center" />}
          {perms.manageSession && (
            <button
              type="button"
              onClick={() => setModal("menu")}
              aria-label="Gérer l'événement"
              title="Gérer l'événement"
              className="p-1.5 rounded-full bg-white border border-amber-300 text-amber-800 hover:border-amber-500 active:scale-95 transition-all"
            >
              <Icon.Settings className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap mb-1">
        <p className="text-sm font-semibold text-amber-950">
          {formatDateFR(event.date)} · {formatTimeFR(event.time)}
        </p>
        <OneOffPill match={event} />
      </div>
      <OneOffInfo sessionMatches={session} className="mb-3" />
      {event.note && (
        <p className="text-xs text-amber-950 whitespace-pre-line break-words mb-3">{event.note}</p>
      )}
      {!withPresence ? null : started && !hasAnswered && !perms.editPastPresences ? (
        <p className="text-xs text-amber-950">
          L'événement a commencé : il n'est plus possible de répondre.
        </p>
      ) : (
        <AvailabilityButtons
          sessionMatches={session}
          statusSlot={hasAnswered ? statusSlot : null}
        />
      )}

      {modal === "menu" && (
        <Modal title="Gérer l'événement" onClose={close}>
          {actions.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setModal(a.id)}
              className={cn(
                "w-full flex items-center gap-3 p-3 rounded-xl border text-left text-sm font-medium",
                a.danger
                  ? "bg-rose-50 border-rose-200 hover:border-rose-400 text-rose-700"
                  : "bg-[var(--color-surface-2)] border-[var(--color-border)] hover:border-sky-300"
              )}
            >
              <a.icon className="w-4 h-4 shrink-0" />
              {a.label}
            </button>
          ))}
        </Modal>
      )}
      {modal === "responses" && (
        <ResponsesModal
          sessionMatches={session}
          onClose={close}
          onEditPresence={canEditPresences ? () => setModal("presence") : null}
        />
      )}
      {modal === "presence" && <ManagePresenceModal sessionMatches={session} onClose={close} />}
      {modal === "invite" && <InvitePlayersModal sessionMatches={session} onClose={close} />}
      {modal === "edit" && <EventFormModal event={event} onClose={close} />}
      {modal === "delete" && <DeleteEventModal event={event} onClose={close} />}
    </Card>
  );
}
