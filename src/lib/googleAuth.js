// Google sign-in for the Drive cover archive (Windows and Android apps).
//
// Windows: the Go side runs the browser sign-in (loopback + PKCE) and hands
// back tokens; the refresh token is kept in this device's meta store.
// Android: Google Play services hands out short-lived access tokens directly
// (GoogleAuthPlugin.java) and renews them silently.
// The only permission asked for is drive.appdata: a hidden folder in the
// user's Drive that only Ayame can see. Ayame can't see any other file.
import { registerPlugin } from '@capacitor/core';
import { getMeta, setMeta } from './db';
import { isDesktopApp, isNativeApp } from './platform';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

const DESKTOP_ID = import.meta.env.VITE_GOOGLE_DESKTOP_CLIENT_ID || '';
// Google treats an installed app's client secret as public (it can't be kept
// secret in a program people download); PKCE protects the sign-in.
const DESKTOP_SECRET = import.meta.env.VITE_GOOGLE_DESKTOP_CLIENT_SECRET || '';
const ANDROID_ID = import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID || '';

const AUTH_KEY = 'googleAuth'; // { email?, refreshToken? (Windows) }
const GoogleAuth = registerPlugin('GoogleAuth');
const go = () => window.go?.main?.App;

/** Whether this build can sign in to Google (the browser version can't). */
export function googleSignInAvailable() {
  if (isDesktopApp()) return !!DESKTOP_ID;
  if (isNativeApp()) return !!ANDROID_ID;
  return false;
}

export class SignedOutError extends Error {
  constructor() {
    super('Google Drive was disconnected. Connect it again in Settings.');
    this.name = 'SignedOutError';
  }
}

let cached = null; // { token, expiresAt }

function remember(token, expiresIn) {
  cached = { token, expiresAt: Date.now() + Math.max(60, (expiresIn || 3600) - 120) * 1000 };
  return token;
}

/** The saved sign-in, or null when Drive isn't connected on this device. */
export async function getGoogleAccount() {
  return (await getMeta(AUTH_KEY)) || null;
}

export function saveGoogleAccount(patch) {
  return getGoogleAccount().then((prev) => setMeta(AUTH_KEY, { ...(prev || {}), ...patch }));
}

/** Sign in with the browser (Windows) or Google's sheet (Android). */
export async function signInToGoogle() {
  if (!googleSignInAvailable()) throw new Error('Google Drive is only available in the Windows and Android apps.');
  if (isDesktopApp()) {
    const t = await go().GoogleSignIn(DESKTOP_ID, DESKTOP_SECRET, DRIVE_SCOPE);
    if (!t.refreshToken) throw new Error('Google didn’t allow offline access. Try again.');
    await setMeta(AUTH_KEY, { refreshToken: t.refreshToken });
    return remember(t.accessToken, t.expiresIn);
  }
  const { accessToken } = await GoogleAuth.authorize({ scopes: [DRIVE_SCOPE], interactive: true });
  await setMeta(AUTH_KEY, { signedIn: true });
  return remember(accessToken, 3600);
}

/**
 * A current access token, renewed without asking when possible. Throws
 * SignedOutError when the user has to connect again.
 */
export async function getAccessToken() {
  if (cached && Date.now() < cached.expiresAt) return cached.token;
  const account = await getGoogleAccount();
  if (!account) throw new SignedOutError();
  if (isDesktopApp()) {
    if (!account.refreshToken) throw new SignedOutError();
    try {
      const t = await go().GoogleRefresh(DESKTOP_ID, DESKTOP_SECRET, account.refreshToken);
      return remember(t.accessToken, t.expiresIn);
    } catch (err) {
      if (String(err?.message || err).includes('google-signed-out')) {
        await setMeta(AUTH_KEY, undefined);
        throw new SignedOutError();
      }
      throw err instanceof Error ? err : new Error(String(err));
    }
  }
  try {
    const { accessToken } = await GoogleAuth.authorize({ scopes: [DRIVE_SCOPE], interactive: false });
    return remember(accessToken, 3600);
  } catch (err) {
    if (err?.code === 'NEEDS_SIGN_IN') throw new SignedOutError();
    throw err;
  }
}

/** Forget the current token (Drive said it's no longer valid). */
export function dropAccessToken() {
  cached = null;
}

/** Disconnect: revoke Ayame's access at Google and forget it here. */
export async function signOutOfGoogle() {
  const account = await getGoogleAccount();
  const token = account?.refreshToken || cached?.token;
  cached = null;
  await setMeta(AUTH_KEY, undefined);
  if (token) {
    try {
      await (window.CapacitorWebFetch || fetch)(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
      });
    } catch {
      // Offline: access still ends when the token expires, and the user can
      // remove Ayame at myaccount.google.com.
    }
  }
}
