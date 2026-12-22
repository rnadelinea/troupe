import {
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
  type FirebaseError,
} from "firebase/app";
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword as firebaseSignInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type Unsubscribe,
  type User,
} from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export interface FirebaseAuthSummary {
  uid: string;
  isAnonymous: boolean;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  providerIds: string[];
}

export function toAuthSummary(user: User): FirebaseAuthSummary {
  return {
    uid: user.uid,
    isAnonymous: user.isAnonymous,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    providerIds: user.providerData.map((p) => p.providerId),
  };
}

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) return null;
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirestoreDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedDb) {
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export function subscribeAuthState(
  onChange: (user: User | null) => void
): Unsubscribe | null {
  const auth = getFirebaseAuth();
  if (!auth) return null;
  return onAuthStateChanged(auth, onChange);
}

export async function ensureAnonymousAuth(): Promise<User | null> {
  const auth = getFirebaseAuth();
  if (!auth) return null;
  if (auth.currentUser) return auth.currentUser;
  const cred = await signInAnonymously(auth);
  return cred.user;
}

function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

export function formatAuthError(err: unknown): string {
  const code = getAuthErrorCode(err);
  switch (code) {
    case "auth/popup-closed-by-user":
      return "Sign-in window was closed before completing.";
    case "auth/cancelled-popup-request":
      return "Sign-in popup was canceled. Please try again.";
    case "auth/popup-blocked":
      return "Your browser blocked the sign-in popup. Please allow popups and try again.";
    case "auth/unauthorized-domain":
      return "This domain is not yet authorized in Firebase Authentication settings.";
    case "auth/user-not-found":
      return "No account found with this email. Please check the address or create an account.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
      return "Incorrect email or password. Please try again.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password must be at least 6 characters long.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/operation-not-allowed":
      return "This sign-in method isn't enabled yet in Firebase Console.";
    default:
      return err instanceof Error
        ? err.message
        : "Authentication failed. Please try again.";
  }
}

export async function signInWithGoogle(): Promise<{
  user: User;
  upgradedAnonymous: boolean;
}> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error("Firebase is not configured.");
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  if (auth.currentUser?.isAnonymous) {
    try {
      const cred = await linkWithPopup(auth.currentUser, provider);
      return { user: cred.user, upgradedAnonymous: true };
    } catch (err) {
      const code = getAuthErrorCode(err);
      if (
        code === "auth/credential-already-in-use" ||
        code === "auth/email-already-in-use"
      ) {
        const existingCred = GoogleAuthProvider.credentialFromError(
          err as FirebaseError
        );
        if (existingCred) {
          const signedIn = await signInWithCredential(auth, existingCred);
          return { user: signedIn.user, upgradedAnonymous: false };
        }
        const signedIn = await signInWithPopup(auth, provider);
        return { user: signedIn.user, upgradedAnonymous: false };
      }
      throw err;
    }
  }

  const cred = await signInWithPopup(auth, provider);
  return { user: cred.user, upgradedAnonymous: false };
}

export async function signUpWithEmailPassword(
  name: string,
  email: string,
  password: string
): Promise<{ user: User; upgradedAnonymous: boolean }> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error("Firebase is not configured.");
  }

  const trimmedName = name.trim();
  const trimmedEmail = email.trim();

  if (auth.currentUser?.isAnonymous) {
    const emailCred = EmailAuthProvider.credential(trimmedEmail, password);
    const res = await linkWithCredential(auth.currentUser, emailCred);
    if (trimmedName) {
      await updateProfile(res.user, { displayName: trimmedName });
    }
    return { user: res.user, upgradedAnonymous: true };
  }

  const res = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  if (trimmedName) {
    await updateProfile(res.user, { displayName: trimmedName });
  }
  return { user: res.user, upgradedAnonymous: false };
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error("Firebase is not configured.");
  }
  const res = await firebaseSignInWithEmailAndPassword(
    auth,
    email.trim(),
    password
  );
  return res.user;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error("Firebase is not configured.");
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export async function updateAuthDisplayName(name: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser || auth.currentUser.isAnonymous) return;
  const trimmed = name.trim();
  if (!trimmed) return;
  await updateProfile(auth.currentUser, { displayName: trimmed });
}

export async function signOutUser(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}

export function getBasePath(): string {
  return process.env.NEXT_PUBLIC_BASE_PATH ?? "";
}
