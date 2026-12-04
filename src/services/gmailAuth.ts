import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from './firebaseClient';

// OAuth access token is kept strictly in JS memory for security (never persisted to storage)
let cachedAccessToken: string | null = null;

export interface GmailSession {
  user: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
  } | null;
  hasAccessToken: boolean;
}

function toSession(user: User | null): GmailSession {
  if (!user) {
    return { user: null, hasAccessToken: false };
  }
  return {
    user: {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email || 'Conta Google',
      photoURL: user.photoURL || undefined,
    },
    hasAccessToken: Boolean(cachedAccessToken),
  };
}

export async function signInWithGmail(): Promise<{
  session: GmailSession;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/gmail.send');
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;

  if (!token) {
    throw new Error(
      'Não foi possível obter a permissão de envio do Gmail. Tente conectar novamente.'
    );
  }

  cachedAccessToken = token;
  return {
    session: toSession(result.user),
    accessToken: token,
  };
}

export async function signInWithGoogleCloud(): Promise<{
  user: User;
  idToken: string;
  session: GmailSession;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken && !cachedAccessToken) {
    cachedAccessToken = credential.accessToken;
  }
  const idToken = await result.user.getIdToken(true);
  return {
    user: result.user,
    idToken,
    session: toSession(result.user),
  };
}

export async function getCurrentFirebaseIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function logoutGmail(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGmailAccessToken(): void {
  cachedAccessToken = null;
}

export function getCurrentGmailSession(): GmailSession {
  return toSession(auth.currentUser);
}

export function subscribeGmailAuthState(
  callback: (session: GmailSession, rawUser: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
    }
    callback(toSession(user), user);
  });
}
