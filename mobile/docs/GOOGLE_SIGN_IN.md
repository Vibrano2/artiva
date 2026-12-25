# Native Google sign-in (mobile)

Status: code is implemented and fail-closed. It stays in the
"setup needed" state until the owner completes the Firebase console steps
below and rebuilds the APK. Email sign-in is unaffected either way.

## How it works

1. `app/auth.tsx` shows the Google button. When configured, tapping it mounts
   the flow in `src/lib/google.ts`; when not configured the button is disabled
   with a setup note and only a link to web Google sign-in is offered.
2. `src/lib/google.ts` uses the expo-auth-session Google provider
   (`Google.useIdTokenAuthRequest`, authorization-code flow with PKCE in the
   system browser) and returns a Google `id_token`.
3. `src/lib/auth.tsx` (`signInWithGoogleIdToken`) exchanges it for a Firebase
   session: `signInWithCredential(auth, GoogleAuthProvider.credential(idToken))`.
4. The existing `onAuthStateChanged` handler then syncs the backend session
   (`POST /api/auth/login`), exactly as for email sign-in. No backend change
   is needed.

Packages (Expo SDK 58): `expo-auth-session`, `expo-web-browser`,
`expo-crypto` are installed and `expo-web-browser` is in the `app.json`
plugins. The `artiva` scheme is already in `app.json`; on Android the OAuth
redirect is `app.myartiva.mobile:/oauthredirect`, derived automatically from
the application ID. There is no redirect URI to register in Google console
for the Android client: it is identified by package name + signing SHA-1.

Configuration is read from env (client IDs are public identifiers, not
secrets, but they are project config so they live with the other
`EXPO_PUBLIC_*` values):

- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (required on every platform)
- `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` (required on Android)
- `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` (required only if/when iOS ships)

## Owner steps (Firebase / Google console)

1. Open the existing Artiva Firebase project (the one the web app and
   `mobile/.env.local` already point at) at console.firebase.google.com.
2. Authentication -> Sign-in method -> Google: confirm it is enabled with a
   support email set (already enabled per the owner's screenshot). Under its
   "Web SDK configuration" you can see the **Web client ID**; copy it for
   step 6.
3. Project settings (gear icon) -> General -> "Add app" -> Android:
   - Android package name: `app.myartiva.mobile`
   - App nickname: `Artiva Android` (any nickname is fine)
   - Debug signing certificate SHA-1: register the keystore the APK is
     actually signed with. The current builds (debug and release) use
     `mobile/android/app/debug.keystore`. Get its SHA-1 with:
     `keytool -list -v -keystore mobile/android/app/debug.keystore -alias androiddebugkey -storepass android`
     (or `cd mobile/android && ./gradlew signingReport` and read the SHA1
     line). Add the SHA-256 fingerprint too while you are there.
   - When a real release keystore is created later, add its SHA-1/SHA-256 as
     additional fingerprints (Project settings -> the Android app -> "Add
     fingerprint"), or Google sign-in will fail on release-signed builds.
     If EAS managed credentials are adopted later, `eas credentials` shows
     that keystore's SHA-1; add it the same way.
4. Download the generated `google-services.json` and place it at
   `mobile/google-services.json`. Then add to `mobile/app.json` under
   `expo.android`: `"googleServicesFile": "./google-services.json"`.
   Only add that line once the file exists, or prebuild fails. The file is
   not a secret. Note: the current JS-SDK flow does not read it at runtime;
   registering the Android app + SHA-1 is what creates the Android OAuth
   client. The file itself is needed for native Firebase/FCM (see Push).
   If you add fingerprints after downloading, re-download the file so it
   contains the new OAuth client.
5. Get the **Android client ID**: Google Cloud console
   (console.cloud.google.com) -> same project -> APIs & Services ->
   Credentials -> OAuth 2.0 Client IDs -> the Android client for
   `app.myartiva.mobile`. (The "Web client (auto created by Google
   Service)" entry there is the same Web client ID as in step 2; do not
   swap them: `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` must be the Web one.)
6. Add both IDs to `mobile/.env.local`:
   ```
   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web client id>
   EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=<android client id>
   ```
   `EXPO_PUBLIC_*` values are inlined at bundle time. For local builds
   `.env.local` is enough; if EAS Build is adopted, also set both as EAS
   environment variables for the build profile, since `.env.local` is not
   uploaded.
7. Rebuild the APK (the new native modules cannot arrive via a JS-only
   update): `cd mobile && npx expo run:android` for a dev build, or the
   usual Gradle/EAS release build. Restart Metro with a cleared cache
   (`npx expo start -c`) when testing in a dev client so the new env values
   are picked up.

## Verify

- Fresh install of the rebuilt APK -> Log in -> "Continue with Google" is
  enabled (no "setup needed" note) -> system browser account picker ->
  returns to the app signed in, profile loads (backend sync ran).
- Cancel the browser sheet: back on the auth screen, no error, button
  usable again.
- An email that already has a password account shows the
  "different sign-in method" message instead of a raw Firebase error.

## Troubleshooting

- `DEVELOPER_ERROR` / sign-in fails immediately: the SHA-1 of the signing
  keystore does not match a fingerprint registered on the Android app, or
  the Android client ID is from a different project.
- Button still shows "setup needed": env values missing at bundle time;
  check `.env.local` names exactly, clear Metro cache, rebuild.
- Works in debug, fails in release: release keystore SHA-1 not added
  (step 3).

## Push / FCM cross-reference

Native push is not live yet (the notifications screen only requests
permission; there is no backend Expo/FCM token endpoint). Steps 3-4 above
(Android app registration + `google-services.json` +
`android.googleServicesFile`) are the same prerequisites FCM delivery via
expo-notifications needs, so doing them for Google sign-in also unblocks
push. The remaining push work is separate: a backend endpoint to store
device tokens and FCM server credentials on the backend (service account,
server-side only, never in the app).
