import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const configWithDb = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };
const customDatabaseId = configWithDb.firestoreDatabaseId?.trim();

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = customDatabaseId ? getFirestore(app, customDatabaseId) : getFirestore(app);

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

// Secondary isolated auth instance solely for adding extra Gmail sender accounts
// without signing out the workspace owner in `auth`.
const gmailConnectorApp =
  getApps().find((a) => a.name === 'gmail-connector') ||
  initializeApp(firebaseConfig, 'gmail-connector');
const gmailConnectorAuth = getAuth(gmailConnectorApp);

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
];

// In-memory access token store (never stored in localStorage, sessionStorage, or Firestore)
const gmailAccessTokens = new Map<string, string>();

export function getGmailTokenForEmail(email: string): string | null {
  return gmailAccessTokens.get(email.toLowerCase()) ?? null;
}

export function setGmailTokenForEmail(email: string, token: string): void {
  if (email && token) {
    gmailAccessTokens.set(email.toLowerCase(), token);
  }
}

export function clearAllGmailTokens(): void {
  gmailAccessTokens.clear();
}

export function getConnectedTokenCount(): number {
  return gmailAccessTokens.size;
}

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firestoreDatabaseId}/data?openUpgradeDialog=true`;

export function isFirestoreQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('resource-exhausted') ||
    lower.includes('quota limit exceeded') ||
    lower.includes('quota exceeded') ||
    lower.includes('free daily')
  );
}

// Connection validation check required on boot
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore is offline. Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));

  if (isFirestoreQuotaError(error)) {
    throw new Error(
      `Firestore daily free-tier quota exceeded (resets at midnight Pacific). Upgrade your database plan at ${FIRESTORE_UPGRADE_URL}`
    );
  }

  throw new Error(JSON.stringify(errInfo));
}

export async function signInWorkspaceWithGoogle(): Promise<{
  user: User;
  gmailAccessToken: string | null;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken ?? null;
  if (token && result.user.email) {
    setGmailTokenForEmail(result.user.email, token);
  }
  return { user: result.user, gmailAccessToken: token };
}

export async function connectAdditionalGmailAccount(loginHint?: string): Promise<{
  email: string;
  displayName: string;
  photoUrl: string;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    prompt: loginHint ? 'consent' : 'select_account',
  };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);

  const result = await signInWithPopup(gmailConnectorAuth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  const email = result.user.email;
  if (!accessToken || !email) {
    throw new Error('Could not obtain Gmail OAuth token from Google sign-in.');
  }

  setGmailTokenForEmail(email, accessToken);
  const displayName = result.user.displayName || email.split('@')[0] || email;
  const photoUrl = result.user.photoURL || '';

  // Sign out of secondary connector auth immediately so primary session stays untouched
  await gmailConnectorAuth.signOut().catch(() => undefined);

  return { email, displayName, photoUrl, accessToken };
}

export async function signOutWorkspace(): Promise<void> {
  clearAllGmailTokens();
  await auth.signOut();
}

export { onAuthStateChanged };
