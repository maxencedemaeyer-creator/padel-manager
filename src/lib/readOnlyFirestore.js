// MODE LECTURE SEULE — remplace "firebase/firestore" uniquement dans les
// prévisualisations (voir vite.config.ts). Tout est réexporté tel quel, sauf
// les fonctions d'écriture, qui ne font rien : l'interface réagit comme
// d'habitude, mais aucune donnée réelle n'est modifiée.
import { doc, getDoc } from "firebase/firestore";
export * from "firebase/firestore";

const noop = async () => undefined;

export const setDoc = noop;
export const updateDoc = noop;
export const deleteDoc = noop;

// Renvoie une référence avec un identifiant neuf, sans rien écrire.
export const addDoc = async (collectionRef) => doc(collectionRef);

export const writeBatch = () => {
  const batch = {
    set: () => batch,
    update: () => batch,
    delete: () => batch,
    commit: async () => undefined,
  };
  return batch;
};

// Exécute la logique de la transaction avec de vraies lectures mais des
// écritures sans effet.
export const runTransaction = async (_db, updateFunction) => {
  const tx = {
    get: (ref) => getDoc(ref),
    set: () => tx,
    update: () => tx,
    delete: () => tx,
  };
  return updateFunction(tx);
};
