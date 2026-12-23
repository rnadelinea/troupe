/** Stands in for Firebase in builds without its keys (see next.config.ts), so phones don't
    download it for nothing. Nothing here runs: every caller checks isFirebaseConfigured first. */
const off = (): never => {
  throw new Error("Firebase isn’t set up");
};
export class GoogleAuthProvider {}
export class EmailAuthProvider {
  static credential = off;
}
export const getApps = () => [];
export {
  off as getApp, off as initializeApp,
  off as createUserWithEmailAndPassword, off as getAuth, off as linkWithCredential, off as linkWithPopup,
  off as onAuthStateChanged, off as sendPasswordResetEmail, off as signInAnonymously, off as signInWithCredential,
  off as signInWithEmailAndPassword, off as signInWithPopup, off as signOut, off as updateProfile,
  off as getFirestore, off as doc, off as getDoc, off as setDoc, off as deleteDoc, off as collection,
  off as query, off as where, off as onSnapshot, off as updateDoc, off as writeBatch, off as runTransaction,
  off as arrayUnion, off as arrayRemove, off as deleteField, off as serverTimestamp, off as getDocs, off as getDocFromServer,
};
