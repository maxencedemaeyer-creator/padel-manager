// ─────────────────────────────────────────────────────────────────────────
// Authentification — sélection joueur + clavier PIN tactile + création du
// premier compte admin + le Provider racine (AuthGate).
// ─────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { db, SESSION_KEY, SESSION_TOKEN_KEY } from "../../firebase";
import { cn, isPlayerAdmin } from "../../lib/utils";
import { getPermissions } from "../../lib/permissions";
import { setActivityLogToken } from "../../lib/activityLog";
import { usePlayers } from "../../hooks/useFirestoreData";
import { AppDataContext } from "../../context/AppContext";
import Icon from "../icons/Icon";
import { Field, Button, inputClass } from "../ui";
import { SplashHold, SplashDone } from "../../lib/splash";
import { PlayerAvatar } from "../players/PlayerAvatar";

// Date d'expiration (en ms) lue dans le jeton de session, ou null.
// Le contenu du jeton est lisible (seule la signature est secrète).
const REFRESH_BEFORE_MS = 30 * 24 * 60 * 60 * 1000; // 30 jours
function readTokenExpiry(token) {
  try {
    if (!token || !token.includes(".")) return null;
    const b64 = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4)));
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch (e) {
    return null;
  }
}

// Couleurs du thème sombre de l'écran de connexion : les textes « dim » et
// « faint » utilisés par les composants deviennent des blancs transparents.
const AUTH_DARK_VARS = {
  "--color-text": "#FFFFFF",
  "--color-text-dim": "rgba(255,255,255,0.65)",
  "--color-text-faint": "rgba(255,255,255,0.45)",
  "--color-border": "rgba(255,255,255,0.14)",
  // Design "C" : sur fond bleu nuit, l'accent est un bleu plus clair.
  "--color-lime": "#3B82F6",
  "--color-lime-dim": "#2563EB",
};

export function PlayerTile({ player, onClick }) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col items-center gap-2 p-3 rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-sm hover:bg-white/[0.1] hover:border-[var(--color-lime)]/60 active:scale-[0.97] transition-all"
    >
      <PlayerAvatar player={player} size={56} />
      <span className="text-xs font-semibold text-center leading-tight text-white">
        {player.name}
      </span>
    </button>
  );
}

export function PinKeypad({ player, players, onBack, onSuccess }) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);

  const press = (d) => {
    if (digits.length >= 4 || error || checking) return;
    const next = digits + d;
    setDigits(next);
    if (next.length === 4) {
      setTimeout(async () => {
        setChecking(true);
        // Le code n'est jamais comparé dans le navigateur : on demande au
        // serveur (api/verify-pin.js) de vérifier, car lui seul a le droit
        // de lire les codes PIN réels (voir firestore.rules —
        // player_credentials est totalement verrouillée côté client).
        try {
          const response = await fetch("/api/verify-pin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerId: player.id, pin: next }),
          });
          const data = await response.json();
          if (data.ok && data.loginAsPlayerId) {
            const target = players.find((p) => p.id === data.loginAsPlayerId);
            if (target) {
              setChecking(false);
              onSuccess(target, data.sessionToken);
              return;
            }
          }
        } catch (e) {
          console.error("Erreur de vérification du code PIN :", e);
        }
        setChecking(false);
        setError(true);
        setTimeout(() => {
          setError(false);
          setDigits("");
        }, 550);
      }, 120);
    }
  };
  const backspace = () => setDigits((d) => d.slice(0, -1));

  return (
    <div className="flex flex-col items-center pm-rise">
      <button
        onClick={onBack}
        className="self-start flex items-center gap-1 text-sm text-[var(--color-text-dim)] mb-4"
      >
        <Icon.Chevron className="w-4 h-4 rotate-180" /> Retour
      </button>

      <PlayerAvatar player={player} size={72} className="mb-3 ring-4 ring-white/10" />
      <p className="pm-display font-bold text-lg mb-1 text-white">{player.name}</p>
      <p className="text-xs text-[var(--color-text-dim)] mb-6">
        Entrez votre code à 4 chiffres
      </p>

      <div
        className={cn(
          "flex gap-4 mb-8",
          error && "pm-shake"
        )}
      >
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={cn(
              "w-4 h-4 rounded-full border-2 transition-colors",
              error
                ? "border-[var(--color-danger)] bg-[var(--color-danger)]"
                : i < digits.length
                ? "border-[var(--color-lime)] bg-[var(--color-lime)]"
                : "border-white/30 bg-transparent"
            )}
          />
        ))}
      </div>
      {error && (
        <p className="text-[var(--color-danger)] text-xs font-semibold -mt-5 mb-5">
          Code incorrect, réessayez
        </p>
      )}

      <div className="grid grid-cols-3 gap-3 w-full max-w-[280px]">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button
            key={d}
            onClick={() => press(d)}
            className="pm-mono aspect-square rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-sm text-white hover:bg-white/[0.1] text-xl font-bold hover:border-[var(--color-lime)]/50 active:scale-95 transition-all"
          >
            {d}
          </button>
        ))}
        <div />
        <button
          onClick={() => press("0")}
          className="pm-mono aspect-square rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-sm text-white hover:bg-white/[0.1] text-xl font-bold hover:border-[var(--color-lime)]/50 active:scale-95 transition-all"
        >
          0
        </button>
        <button
          onClick={backspace}
          className="aspect-square rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-sm text-white hover:bg-white/[0.1] flex items-center justify-center text-[var(--color-text-dim)] active:scale-95 transition-all"
        >
          <Icon.Backspace className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export function BootstrapAdmin() {
  const [name, setName] = useState("Maxence");
  const [code, setCode] = useState("");
  const [saving, setSaving] = useState(false);

  const create = async () => {
    if (!name.trim() || code.length !== 4) return;
    setSaving(true);
    try {
      // Le code PIN n'est plus jamais écrit sur la fiche joueur elle-même
      // (lisible par tous) : la fiche est créée sans lui, puis le code est
      // enregistré séparément via le serveur, dans la collection verrouillée
      // player_credentials (voir api/manage-pin.js).
      const playerRef = await addDoc(collection(db, "players"), {
        name: name.trim(),
        email: "",
        isAdmin: true,
        isCreditor: true,
        creditBalance: 0,
        level: "Pas de niveau",
        levelSortValue: 0,
        emoji: "🎾",
        dominantHand: "Droitier",
        preferredSide: "Polyvalent",
        federation: "Aucune",
        createdAt: serverTimestamp(),
      });
      const response = await fetch("/api/manage-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set", playerId: playerRef.id, accessCode: code }),
      });
      const data = await response.json();
      if (!data.ok) {
        throw new Error(data.error || "Échec de l'enregistrement du code PIN.");
      }
    } catch (error) {
      alert("Erreur : " + error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-sm pm-rise">
      <div className="w-14 h-14 rounded-2xl bg-[var(--color-lime)]/15 border border-[var(--color-lime)]/40 flex items-center justify-center mb-4 text-[var(--color-lime)]">
        <Icon.Shield className="w-7 h-7" />
      </div>
      <h2 className="pm-display font-bold text-2xl mb-1">Bienvenue 👋</h2>
      <p className="text-sm text-[var(--color-text-dim)] mb-6">
        Aucun joueur n'existe encore. Créez le premier compte, administrateur
        du club, pour démarrer.
      </p>
      <Field label="Nom de l'administrateur">
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex. Maxence"
        />
      </Field>
      <Field label="Code PIN (4 chiffres)">
        <input
          className={cn(inputClass, "pm-mono tracking-[0.3em] text-center")}
          value={code}
          maxLength={4}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
        />
      </Field>
      <Button
        className="w-full mt-2"
        onClick={create}
        disabled={saving || !name.trim() || code.length !== 4}
      >
        {saving ? "Création..." : "Créer le compte administrateur"}
      </Button>
    </div>
  );
}

// Logo + nom de l'app, centrés en haut de l'écran de sélection du profil
// (02/11/2026 : thème sombre, comme le reste de l'app et l'écran
// d'ouverture — remplace l'ancien bandeau blanc).
function AuthBrand() {
  return (
    <div className="flex flex-col items-center text-center mb-8 pm-rise">
      <img
        src="/icon-192.png"
        alt=""
        className="w-20 h-20 rounded-3xl shadow-[0_12px_40px_rgba(0,0,0,0.35)] ring-1 ring-white/15 mb-4"
      />
      <h1 className="pm-display font-extrabold text-3xl text-white">Padel Manager</h1>
      <p className="text-sm text-white/60 mt-1.5">Sélectionnez votre profil pour vous connecter</p>
    </div>
  );
}

export function AuthGate({ children }) {
  const { players: allPlayers, loading } = usePlayers();
  // Un joueur "supprimé" par l'admin n'est jamais vraiment effacé de Firebase :
  // il est simplement marqué `archived: true` (voir EditPlayerModal). On le
  // garde donc en mémoire (archivedPlayers, pour la suggestion de
  // réactivation dans "Ajouter un joueur") mais il disparaît de partout
  // ailleurs dans l'app — écran de connexion, onglet Équipe, assignation aux
  // matchs, etc. — puisque `players` (celui distribué à toute l'app via le
  // contexte) ne contient plus que les joueurs actifs.
  const players = useMemo(() => allPlayers.filter((p) => !p.archived), [allPlayers]);
  const archivedPlayers = useMemo(() => allPlayers.filter((p) => p.archived), [allPlayers]);
  // Sous-liste des joueurs occasionnels non-test, révélée à la demande sur
  // l'écran de connexion via le lien "Je suis un joueur occasionnel".
  const occasionalPlayers = useMemo(
    () => players.filter((p) => !p.isTest && p.isOccasional),
    [players]
  );
  const [connectedPlayer, setConnectedPlayer] = useState(null);
  const [sessionToken, setSessionToken] = useState(null);
  const [selectedForPin, setSelectedForPin] = useState(null);
  const [restoring, setRestoring] = useState(true);
  // Joueurs occasionnels : n'apparaissent pas dans la grille principale de
  // l'écran de connexion — un petit lien en dessous ("Je suis un joueur
  // occasionnel") les révèle à la demande, sans jamais toucher à la grille
  // normale (voir feature "joueurs occasionnels").
  const [showOccasionalLogin, setShowOccasionalLogin] = useState(false);

  // Restauration de session (localStorage)
  useEffect(() => {
    if (loading) return;
    try {
      const savedId = localStorage.getItem(SESSION_KEY);
      if (savedId) {
        const found = players.find((p) => p.id === savedId);
        const savedToken = localStorage.getItem(SESSION_TOKEN_KEY) || null;
        const tokenExp = readTokenExpiry(savedToken);
        if (found && tokenExp && tokenExp > Date.now()) {
          setConnectedPlayer(found);
          setSessionToken(savedToken);
          // Renouvellement automatique (02/11/2026) : s'il reste moins de
          // 30 jours, on demande un nouveau jeton au serveur, sans bloquer
          // l'ouverture de l'app. Aucune lecture/écriture Firebase.
          if (tokenExp - Date.now() < REFRESH_BEFORE_MS) {
            fetch("/api/verify-pin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "refresh", token: savedToken }),
            })
              .then((r) => r.json())
              .then((data) => {
                if (data && data.ok && data.sessionToken) {
                  setSessionToken(data.sessionToken);
                  try {
                    localStorage.setItem(SESSION_TOKEN_KEY, data.sessionToken);
                  } catch (e) {}
                }
              })
              .catch(() => {});
          }
        } else if (found) {
          // Jeton absent ou expiré : le serveur refuserait toutes les
          // actions protégées (« Session invalide ou expirée »). On renvoie
          // donc proprement vers l'écran de connexion — le joueur retape
          // son code PIN une seule fois.
          localStorage.removeItem(SESSION_KEY);
          localStorage.removeItem(SESSION_TOKEN_KEY);
        }
      }
    } catch (e) {
      // localStorage indisponible : on ignore silencieusement
    }
    setRestoring(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // MODE TEST (prévisualisation uniquement, jamais sur le vrai site) : ouvre
  // automatiquement une session, sans code PIN. Joueur choisi : "?as=Prénom"
  // dans l'URL, sinon "Maxence", sinon le joueur nommé "TEST", sinon un compte test, sinon le
  // premier joueur. Aucun jeton serveur : les actions d'admin qui passent par
  // l'API ne marcheront pas, ce qui est voulu (lecture seule).
  const autoLoginDone = useRef(false);
  useEffect(() => {
    if (!__READ_ONLY__ || autoLoginDone.current) return;
    if (loading || restoring || connectedPlayer || players.length === 0) return;
    autoLoginDone.current = true;
    const wanted = new URLSearchParams(window.location.search).get("as");
    const norm = (v) => String(v || "").trim().toLowerCase();
    const pick =
      (wanted && players.find((p) => norm(p.name) === norm(wanted))) ||
      players.find((p) => norm(p.name).startsWith("maxence")) ||
      players.find((p) => norm(p.name) === "test") ||
      players.find((p) => p.isTest) ||
      players[0];
    if (pick) setConnectedPlayer(pick);
  }, [loading, restoring, connectedPlayer, players]);

  // Garder le joueur connecté synchronisé avec les mises à jour temps réel —
  // et le déconnecter immédiatement si un admin vient de le supprimer.
  useEffect(() => {
    if (connectedPlayer) {
      const fresh = players.find((p) => p.id === connectedPlayer.id);
      if (!fresh) {
        logout();
        return;
      }
      if (JSON.stringify(fresh) !== JSON.stringify(connectedPlayer)) {
        setConnectedPlayer(fresh);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players]);

  // useCallback : évite de recréer ces fonctions à chaque rendu d'AuthGate
  // (ex. quand "players" est mis à jour en temps réel), ce qui casserait
  // inutilement la mémoïsation de la valeur de contexte ci-dessous et
  // forcerait toute l'app à se re-rendre pour rien.
  const login = useCallback((player, token) => {
    setConnectedPlayer(player);
    setSessionToken(token || null);
    try {
      localStorage.setItem(SESSION_KEY, player.id);
      if (token) {
        localStorage.setItem(SESSION_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(SESSION_TOKEN_KEY);
      }
    } catch (e) {}
  }, []);

  // Journal d'activité (étape 4 des rôles) : le module qui envoie les lignes
  // au serveur a besoin du jeton de connexion (gardé en mémoire seulement).
  useEffect(() => {
    setActivityLogToken(sessionToken);
  }, [sessionToken]);

  const logout = useCallback(() => {
    setConnectedPlayer(null);
    setSessionToken(null);
    setSelectedForPin(null);
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_TOKEN_KEY);
    } catch (e) {}
  }, []);

  // Mémoïsation de la valeur de contexte : sans ça, un nouvel objet est créé
  // à CHAQUE rendu d'AuthGate, ce qui force toute l'app (tous les
  // composants qui lisent useAppData()) à se re-rendre — même quand rien
  // de pertinent n'a changé. C'était une cause probable de petits délais
  // ressentis un peu partout dans l'app.
  const contextValue = useMemo(
    () => ({
      connectedPlayer,
      sessionToken,
      isAdmin: isPlayerAdmin(connectedPlayer),
      // Droits du joueur connecté (étape 2 des rôles, voir lib/permissions.js).
      perms: getPermissions(connectedPlayer),
      logout,
      players,
      archivedPlayers,
    }),
    [connectedPlayer, sessionToken, logout, players, archivedPlayers]
  );

  if (loading || restoring) {
    // Écran d'ouverture (logo) affiché pendant le chargement — voir lib/splash.js.
    return <SplashHold />;
  }

  if (connectedPlayer) {
    return (
      <AppDataContext.Provider value={contextValue}>
        {children}
      </AppDataContext.Provider>
    );
  }

  // Le bandeau "Padel Manager" n'apparaît que sur l'écran de sélection du
  // profil (clic sur son nom) — pas sur la création du 1er compte admin, ni
  // sur le clavier PIN, qui gardent leur mise en page centrée d'origine.
  // (02/11/2026) Fond bleu foncé « pm-app », identique à l'app connectée.
  return (
    <div className="pm-root pm-app pm-auth min-h-screen flex flex-col" style={AUTH_DARK_VARS}>
      {/* Écran de connexion prêt : fin de l'écran d'ouverture (effet de zoom). */}
      <SplashDone />
      <div className="flex-1 flex flex-col items-center justify-center px-5 py-10">
        {players.length === 0 ? (
          // Création du tout premier compte (écran quasi jamais vu) : carte
          // claire, pour garder les champs de saisie lisibles.
          <div
            className="w-full max-w-sm rounded-3xl bg-[#EEF2FB] p-6"
            style={{ "--color-text": "#14213D", "--color-text-dim": "#5C6B8A", "--color-text-faint": "#93A0BC", "--color-border": "#E3E8F5", color: "#14213D" }}
          >
            <BootstrapAdmin />
          </div>
        ) : selectedForPin ? (
          <PinKeypad
            player={selectedForPin}
            players={players}
            onBack={() => setSelectedForPin(null)}
            onSuccess={login}
          />
        ) : (
          <div className="w-full max-w-sm sm:max-w-xl">
            <AuthBrand />
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 pm-rise">
              {players
                .filter((p) => !p.isTest && !p.isOccasional)
                .map((p) => (
                  <PlayerTile key={p.id} player={p} onClick={() => setSelectedForPin(p)} />
                ))}
            </div>

            {occasionalPlayers.length > 0 &&
              (showOccasionalLogin ? (
                <div className="mt-5 pt-5 border-t border-[var(--color-border)]">
                  <p className="text-xs text-[var(--color-text-dim)] mb-3">Joueurs occasionnels</p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                    {occasionalPlayers.map((p) => (
                      <PlayerTile key={p.id} player={p} onClick={() => setSelectedForPin(p)} />
                    ))}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowOccasionalLogin(true)}
                  className="block mx-auto mt-5 text-xs text-[var(--color-text-dim)] hover:text-[var(--color-text)] underline decoration-dotted"
                >
                  Je suis un joueur occasionnel
                </button>
              ))}

            {/* Petit rappel discret pour récupérer son code — le numéro de
                Max n'apparaît jamais ici ni dans le code source : le lien
                pointe vers une fonction serveur (api/contact-max.js) qui
                connaît seule le numéro, via une variable d'environnement
                Vercel. */}
            <p className="text-center text-[11px] text-[var(--color-text-faint)] mt-6 leading-snug">
              Pas encore de code ? Code perdu ?
              <br />
              <a href="/api/contact-max" target="_blank" rel="noopener noreferrer" className="underline decoration-dotted hover:text-[var(--color-text-dim)] transition-colors">
                Envoie un petit message à Max !
              </a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
