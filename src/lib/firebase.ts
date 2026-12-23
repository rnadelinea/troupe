import {
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
  type FirebaseError,
} from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  onIdTokenChanged,
  signInWithCredential,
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
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export function toAuthSummary(user: User): FirebaseAuthSummary {
  // An account that began as a guest may have its name and photo only here
  const google = user.providerData.find((p) => p.providerId === GoogleAuthProvider.PROVIDER_ID);
  return {
    uid: user.uid,
    email: user.email ?? google?.email ?? null,
    displayName: user.displayName ?? google?.displayName ?? null,
    photoURL: user.photoURL ?? google?.photoURL ?? null,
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

/** Guest and password sessions from before Google was required don't count as signed in */
export function hasGoogle(user: Pick<User, "providerData">): boolean {
  return user.providerData.some((p) => p.providerId === GoogleAuthProvider.PROVIDER_ID);
}

/**
 * Calls back with the Google account signed in here, or null. Also hears a guest being
 * linked to Google, which leaves the account id as it was. Token refreshes repeat the call.
 */
export function subscribeGoogleUser(
  onChange: (user: User | null) => void
): Unsubscribe | null {
  const auth = getFirebaseAuth();
  if (!auth) return null;
  return onIdTokenChanged(auth, (user) => onChange(user && hasGoogle(user) ? user : null));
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
    case "auth/network-request-failed":
      return "Can’t reach Google. Check your connection.";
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
  /** An older guest or password account became this Google one, trips and all */
  linked: boolean;
}> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error("Firebase is not configured.");
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  const old = auth.currentUser;
  if (old && !hasGoogle(old)) {
    try {
      const { user } = await linkWithPopup(old, provider);
      // The database rules look for Google in the token
      await user.getIdToken(true);
      return { user, linked: true };
    } catch (err) {
      const code = getAuthErrorCode(err);
      if (
        code !== "auth/credential-already-in-use" &&
        code !== "auth/email-already-in-use"
      ) {
        throw err;
      }
      // This Google account is already a Troupe account, so open that one
      const known = GoogleAuthProvider.credentialFromError(err as FirebaseError);
      const { user } = known
        ? await signInWithCredential(auth, known)
        : await signInWithPopup(auth, provider);
      return { user, linked: false };
    }
  }

  const { user } = await signInWithPopup(auth, provider);
  return { user, linked: false };
}

export async function updateAuthDisplayName(name: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser) return;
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
