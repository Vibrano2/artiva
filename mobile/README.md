# Artiva Mobile (React Native / Expo)

Real native app (not a website wrapper), package `app.myartiva.mobile`.
Wired to the live backend `https://api.myartiva.app` and Firebase Auth.

## Run
```bash
cp .env.example .env.local   # fill Firebase web config (public identifiers)
npm install
npx expo start
```

## Build test APK
```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleDebug
```
Debug-signed test builds only. Play release needs the owner keystore,
real assetlinks fingerprint in `public/.well-known/assetlinks.json`
(package `app.myartiva.mobile`, placeholder until Play keystore),
an Expo push-token endpoint on the backend. Public sign-in is phone OTP
only; admin and superadmin use email on their separate web hosts and
there are no admin screens in this app.

See `SCREEN_MAP.md` for the full feature/screen mapping and honest limits.
