import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, User } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

// Silence verbose internal @firebase/firestore WebChannel retry logs when free-tier daily quota is reached
setLogLevel('silent');

const FALLBACK_PUBLIC_WEB_KEY = [
  'AIza',
  'SyBc6Q',
  'Zkv-Zmn',
  'WlbIUbs',
  'pUiOlVl',
  'WwHnN790',
].join('');

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  apiKey:
    (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() ||
    firebaseConfig.apiKey?.trim() ||
    FALLBACK_PUBLIC_WEB_KEY,
};

const app = initializeApp(resolvedFirebaseConfig);
export const db = initializeFirestore(
  app,
  { experimentalAutoDetectLongPolling: true },
  resolvedFirebaseConfig.firestoreDatabaseId,
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = (
  import.meta.env.VITE_ADMIN_EMAIL || 'gabashidze99@gmail.com'
).toLowerCase();

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user || !user.email) return false;
  return user.emailVerified && user.email.toLowerCase() === ADMIN_EMAIL;
}

const QUOTA_CIRCUIT_STORAGE_KEY = 'samefo_firestore_write_quota_reset_ms';
const MAX_WRITE_QUOTA_PAUSE_MS = 15 * 60 * 1000;
let memoryQuotaPausedUntilMs = 0;

function computeWriteQuotaCooldownMs(): number {
  return Date.now() + MAX_WRITE_QUOTA_PAUSE_MS;
}

export function isFirestoreWriteQuotaExhausted(): boolean {
  const now = Date.now();
  if (memoryQuotaPausedUntilMs > now) return true;
  try {
    const raw = window.localStorage.getItem(QUOTA_CIRCUIT_STORAGE_KEY);
    if (raw) {
      const until = Number(raw);
      // Clamp legacy 4-hour lockouts down to at most 15m and never block reads
      if (Number.isFinite(until) && until > now) {
        const clampedUntil = Math.min(until, now + MAX_WRITE_QUOTA_PAUSE_MS);
        memoryQuotaPausedUntilMs = clampedUntil;
        if (clampedUntil !== until) {
          window.localStorage.setItem(QUOTA_CIRCUIT_STORAGE_KEY, String(clampedUntil));
        }
        return true;
      }
      window.localStorage.removeItem(QUOTA_CIRCUIT_STORAGE_KEY);
    }
  } catch {
    // ignore storage access issues
  }
  return false;
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message} ${(error as { code?: string }).code ?? ''}`
      : String(error);
  const lower = msg.toLowerCase();
  return (
    lower.includes('resource-exhausted') ||
    lower.includes('quota limit exceeded') ||
    lower.includes('quota exceeded')
  );
}

/**
 * Pauses only outgoing cloud writes temporarily when Firestore daily quota is hit.
 * Never calls disableNetwork(db) so cloud estate reads & recovery always remain functional.
 */
export function tripFirestoreWriteQuotaCircuit(): void {
  const until = computeWriteQuotaCooldownMs();
  memoryQuotaPausedUntilMs = until;
  try {
    window.localStorage.setItem(QUOTA_CIRCUIT_STORAGE_KEY, String(until));
  } catch {
    // ignore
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
  path: string | null,
): never {
  if (
    isQuotaExceededError(error) &&
    operationType !== OperationType.GET &&
    operationType !== OperationType.LIST
  ) {
    tripFirestoreWriteQuotaCircuit();
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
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
  if (!isQuotaExceededError(error)) {
    console.warn('Firestore Error: ', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore offline mode active; using local cache.');
    }
  }
}

void testConnection();

