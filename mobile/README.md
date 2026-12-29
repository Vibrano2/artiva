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
native Google sign-in config and an
Expo push-token endpoint on the backend.

See `SCREEN_MAP.md` for the full feature/screen mapping and honest limits.
