import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.resolve(__dirname, '..', 'firebase-applet-config.json');

export interface FirebaseProjectMeta {
  configured: boolean;
  projectId: string | null;
  firestoreDatabaseId: string | null;
}

export interface VerifiedAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

export function readFirebaseProjectMeta(): FirebaseProjectMeta {
  if (!fs.existsSync(CONFIG_PATH)) {
    return { configured: false, projectId: null, firestoreDatabaseId: null };
  }
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    const projectId = parsed.projectId?.trim() || null;
    const firestoreDatabaseId = parsed.firestoreDatabaseId?.trim() || null;
    if (
      !projectId ||
      projectId === 'remixed-project-id' ||
      firestoreDatabaseId === 'remixed-firestore-database-id'
    ) {
      return { configured: false, projectId: null, firestoreDatabaseId: null };
    }
    return {
      configured: true,
      projectId,
      firestoreDatabaseId,
    };
  } catch {
    return { configured: false, projectId: null, firestoreDatabaseId: null };
  }
}

let cachedAdminApp: App | null = null;

export function getAdminApp(): App | null {
  const meta = readFirebaseProjectMeta();
  if (!meta.configured || !meta.projectId) {
    return null;
  }
  if (!cachedAdminApp) {
    cachedAdminApp = getApps().length
      ? getApp()
      : initializeApp({ projectId: meta.projectId });
  }
  return cachedAdminApp;
}

export async function verifyFirebaseBearerToken(
  authorizationHeader: string | undefined,
): Promise<VerifiedAuthUser> {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    throw new AuthVerificationError(
      'Authentication required. Please sign in to access your WhatsApp Personal AI workspace.',
      401,
      'AUTH_REQUIRED',
    );
  }

  const idToken = authorizationHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) {
    throw new AuthVerificationError(
      'Invalid authentication token format.',
      401,
      'INVALID_AUTH_TOKEN',
    );
  }

  const app = getAdminApp();
  if (!app) {
    throw new AuthVerificationError(
      'Firebase project is not configured on the server.',
      503,
      'FIREBASE_NOT_CONFIGURED',
    );
  }

  try {
    // verifyIdToken(token) works without IAM permissions on both Starter Tier and user-owned projects
    const decoded = await getAuth(app).verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      emailVerified: decoded.email_verified === true,
    };
  } catch {
    throw new AuthVerificationError(
      'Authentication session expired or invalid. Please sign in again.',
      401,
      'INVALID_AUTH_TOKEN',
    );
  }
}

export class AuthVerificationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'AuthVerificationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}
