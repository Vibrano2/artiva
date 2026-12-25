import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';

// Completes the auth session when the browser redirects back into the app.
WebBrowser.maybeCompleteAuthSession();

// Google OAuth client IDs are public identifiers (not secrets), but they are
// per-project config, so they come from env like the Firebase config.
// See mobile/docs/GOOGLE_SIGN_IN.md for how the owner obtains them.
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

// Fail-closed: native Google sign-in is only offered when the client IDs for
// this platform are present. The expo-auth-session Google hook throws when
// the platform client ID is undefined, so useGoogleSignIn must only be
// mounted when googleConfigured is true.
export const googleConfigured = !!webClientId && (
  Platform.OS === 'android' ? !!androidClientId :
  Platform.OS === 'ios' ? !!iosClientId :
  true
);

type Callbacks = {
  onIdToken: (idToken: string) => void;
  onError: (message: string) => void;
  onCancel: () => void;
};

// Opens the system browser for Google sign-in (expo-auth-session Google
// provider, authorization-code flow with PKCE on native) and hands the
// resulting Google id_token to onIdToken. The caller exchanges it for a
// Firebase session via signInWithCredential (see src/lib/auth.tsx), which
// then triggers the existing backend sync in onAuthStateChanged.
export function useGoogleSignIn({ onIdToken, onError, onCancel }: Callbacks) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    webClientId,
    androidClientId,
    iosClientId,
    selectAccount: true,
  });
  // Latest callbacks without re-running the response effect.
  const cb = useRef({ onIdToken, onError, onCancel });
  cb.current = { onIdToken, onError, onCancel };
  const handled = useRef<any>(null);

  useEffect(() => {
    if (!response || handled.current === response) return;
    if (response.type === 'cancel' || response.type === 'dismiss') {
      handled.current = response;
      cb.current.onCancel();
      return;
    }
    if (response.type === 'error') {
      handled.current = response;
      cb.current.onError(response.error?.message || 'Google sign-in failed. Please try again.');
      return;
    }
    if (response.type === 'success') {
      // Native: code is auto-exchanged, id_token arrives on
      // response.authentication.idToken. Web/implicit: params.id_token.
      const idToken = response.authentication?.idToken || response.params?.id_token;
      if (idToken) {
        handled.current = response;
        cb.current.onIdToken(idToken);
      } else if (!response.params?.code) {
        handled.current = response;
        cb.current.onError('Google sign-in did not return a token. Please try again.');
      }
      // else: code exchange still in flight; a follow-up response carries it.
    }
  }, [response]);

  return { ready: !!request, promptAsync };
}
