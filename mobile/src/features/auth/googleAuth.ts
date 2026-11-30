import Constants from 'expo-constants';
import { Linking } from 'react-native';
import { GoogleAuthProvider, signInWithCredential, signInWithCustomToken, getAdditionalUserInfo, type UserCredential } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { firebaseConfig } from '../../lib/firebaseConfig';
import { api } from '../../lib/api';
import { API_BASE_URL } from '../../config';

/**
 * Google Sign-In (native) — @react-native-google-signin/google-signin.
 *
 * The native module does NOT exist inside Expo Go, so the module is loaded
 * lazily the first time a sign-in is attempted — importing this file is always
 * safe. GOOGLE_SIGNIN_ENABLED additionally requires the web OAuth client id,
 * resolved from EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (.env / eas env) first, then
 * expo.extra.googleWebClientId as a build-independent fallback.
 */
const WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
  (Constants.expoConfig?.extra as { googleWebClientId?: string } | undefined)?.googleWebClientId ||
  '';

export const GOOGLE_SIGNIN_ENABLED =
  !!WEB_CLIENT_ID &&
  // Enabled only when executionEnvironment is present and known to be a real
  // native build — if the constant is missing (older/newer Expo Go), stay off
  // rather than crash on a missing native module.
  Constants.executionEnvironment != null &&
  Constants.executionEnvironment !== 'storeClient' &&
  Constants.appOwnership !== 'expo';

let configured = false;

function googleSigninModule(): typeof import('@react-native-google-signin/google-signin') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-google-signin/google-signin');
}

function ensureConfigured() {
  if (configured) return;
  const { GoogleSignin } = googleSigninModule();
  GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, offlineAccess: false });
  configured = true;
}

export type GoogleSignInResult = 'ok' | 'cancelled';

/**
 * Runs the native Google account picker, exchanges the idToken for a Firebase
 * credential, and provisions the teacher profile for brand-new users.
 * Throws a user-facing error message on failure; returns 'cancelled' when the
 * user backs out of the picker.
 */
export async function signInWithGoogleAccount(): Promise<GoogleSignInResult> {
  ensureConfigured();
  const { GoogleSignin, isSuccessResponse, statusCodes } = googleSigninModule();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return 'cancelled';
    const idToken = response.data.idToken;
    if (!idToken) throw new Error('missing_id_token');

    const cred = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, cred);
    await finishGoogleSignIn(result);
    return 'ok';
  } catch (e: any) {
    const code = String(e?.code || '');
    if (code === statusCodes.SIGN_IN_CANCELLED || code === '5') return 'cancelled';
    if (code === statusCodes.IN_PROGRESS) throw new Error('جاري تسجيل الدخول بالفعل — انتظر لحظة.');
    // Any other native-side failure (DEVELOPER_ERROR / missing OAuth client for
    // the signing cert / Play Services issues) → fall back to the hosted web
    // OAuth flow, which does not depend on the app's signing certificate at all.
    return signInWithGoogleWeb();
  }
}

async function finishGoogleSignIn(result: UserCredential) {
  await api.post('/api/auth/sync-claims').catch(() => null);

  // First Google sign-in for this account → create the teacher profile
  // (register-profile is idempotent: it merges, never wipes subscription data).
  if (getAdditionalUserInfo(result)?.isNewUser) {
    const name = result.user.displayName || '';
    const email = result.user.email || '';
    await api
      .post('/api/auth/register-profile', { name, email, phone: '', subject: '', grade_level: [] })
      .catch(() => null);
    await api.post('/api/admin/notify-registration', { name, email }).catch(() => null);
  }
}

/**
 * Server-bridged web OAuth fallback: opens the hosted sign-in page (on the
 * Firebase auth domain — no Android cert requirements), the page completes a
 * web Google sign-in and posts the Firebase ID token to the API, which mints a
 * custom token. The app polls for it and redeems it with signInWithCustomToken.
 */
export async function signInWithGoogleWeb(): Promise<GoogleSignInResult> {
  const session =
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 12) +
    Math.random().toString(36).slice(2, 12);
  const page = `https://${firebaseConfig.authDomain}/auth.html?session=${encodeURIComponent(session)}`;
  const canOpen = await Linking.canOpenURL(page).catch(() => true);
  if (!canOpen) throw new Error('تعذر فتح المتصفح لإتمام تسجيل الدخول.');
  await Linking.openURL(page);

  // Poll until the web flow posts a session token. Timers pause while the app
  // is backgrounded; the loop resumes on return and picks up the token.
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/auth/mobile-google-session?session=${encodeURIComponent(session)}`
      );
      const j = await res.json().catch(() => ({}));
      if (j?.ready && j?.customToken) {
        const result = await signInWithCustomToken(auth, j.customToken);
        await finishGoogleSignIn(result);
        return 'ok';
      }
    } catch {
      /* transient poll failure — keep polling */
    }
  }
  throw new Error('لم يكتمل تسجيل الدخول في المتصفح — ارجع للتطبيق وحاول مرة أخرى.');
}
