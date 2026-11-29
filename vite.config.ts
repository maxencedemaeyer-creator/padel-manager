import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

// MODE LECTURE SEULE (branche "test") : actif sur toute prévisualisation Vercel
// (VERCEL_ENV === 'preview') ou si READ_ONLY=true au build. Jamais sur la
// production (VERCEL_ENV === 'production') : le vrai site n'est pas affecté.
const READ_ONLY =
  process.env.VERCEL_ENV === 'preview' || process.env.READ_ONLY === 'true';

// En mode lecture seule, remplace "firebase/firestore" par une version dont
// les fonctions d'écriture ne font rien (voir src/lib/readOnlyFirestore.js).
// Le fichier de remplacement importe lui-même le vrai module : on ne
// redirige donc pas les imports venant de ce fichier.
const readOnlyFirestorePlugin = () => ({
  name: 'read-only-firestore',
  enforce: 'pre' as const,
  resolveId(source: string, importer?: string) {
    if (
      READ_ONLY &&
      source === 'firebase/firestore' &&
      importer &&
      !importer.includes('readOnlyFirestore')
    ) {
      return path.resolve(__dirname, 'src/lib/readOnlyFirestore.js');
    }
    return null;
  },
});

export default defineConfig(() => {
  return {
    plugins: [readOnlyFirestorePlugin(), react(), tailwindcss()],
    define: {
      __READ_ONLY__: JSON.stringify(READ_ONLY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        output: {
          // Separe les grosses librairies tierces (React, Firebase) du code
          // propre a l'app dans des fichiers distincts, plutot qu'un seul
          // gros fichier ~1 Mo. Deux effets :
          // 1) le navigateur peut telecharger ces morceaux en parallele au
          //    lieu d'un seul bloc ;
          // 2) surtout, comme React/Firebase changent rarement d'une
          //    livraison de fonctionnalite a l'autre (le contenu de ce
          //    fichier reste identique), le navigateur d'un joueur qui a
          //    deja ouvert l'app garde ce morceau en cache d'une mise a jour
          //    a l'autre et n'a plus qu'a retelecharger le petit fichier
          //    contenant le vrai changement, au lieu de tout retelecharger
          //    a chaque nouvelle fonctionnalite livree.
          // "firebase/storage" n'est plus dans ce groupe (04/09/2026) :
          // depuis que lib/avatarUpload.js le charge en import() dynamique
          // (à la demande, seulement pour changer une photo de profil), le
          // laisser dans "vendor-firebase" l'aurait quand même fait
          // atterrir dans ce gros fichier chargé pour TOUT LE MONDE dès
          // l'ouverture de l'app — regrouper manuellement un module annule
          // le découpage automatique que Vite aurait fait pour lui tout
          // seul à partir d'un import() dynamique. Il forme donc maintenant
          // son propre petit fichier séparé, téléchargé uniquement quand
          // quelqu'un change réellement sa photo.
          manualChunks: {
            'vendor-firebase': [
              'firebase/app',
              'firebase/auth',
              'firebase/firestore',
            ],
            'vendor-react': ['react', 'react-dom'],
          },
        },
      },
    },
  };
});
