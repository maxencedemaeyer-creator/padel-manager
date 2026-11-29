// MODE LECTURE SEULE des prévisualisations (branche "test").
// - Les écritures Firestore sont neutralisées (src/lib/readOnlyFirestore.js).
// - Les appels /api/* qui modifient quelque chose sont bloqués ici ; les
//   lectures (connexion, liste des codes, relations...) passent normalement.
// - Un bandeau rappelle qu'on est en mode test.
// Sur le vrai site (__READ_ONLY__ === false), cette fonction ne fait rien.

// Appels /api autorisés car ils ne font que lire : [chemin, actions permises]
// (null = toutes les actions).
const READ_ONLY_API = {
  "/api/verify-pin": null,
  "/api/manage-pin": ["check", "generate", "list"],
  "/api/activity-log": ["list"],
  "/api/admin-relations": ["get", "getMine"],
};

function isAllowed(url, init) {
  const path = String(url).split("?")[0];
  if (!path.startsWith("/api/")) return true;
  if (!(path in READ_ONLY_API)) return false;
  const allowed = READ_ONLY_API[path];
  if (allowed === null) return true;
  try {
    const body = JSON.parse(init && init.body ? init.body : "{}");
    return allowed.includes(body.action);
  } catch {
    return false;
  }
}

export function installReadOnlyMode() {
  if (!__READ_ONLY__) return;

  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (isAllowed(url, init)) return realFetch(input, init);
    return Promise.resolve(
      new Response(JSON.stringify({ ok: true, readOnly: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
  };

  const banner = document.createElement("div");
  banner.textContent = "MODE TEST — rien n'est enregistré";
  banner.style.cssText =
    "position:fixed;top:0;left:0;right:0;z-index:2147483647;" +
    "background:#f59e0b;color:#111;font:700 11px/1 system-ui,sans-serif;" +
    "text-align:center;padding:3px 0;pointer-events:none;letter-spacing:.04em";
  document.body.appendChild(banner);
}
