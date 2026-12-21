# Google Drive and your own OAuth client

Back to the [developer guide](index.md). Utopia ships no OAuth client ids ([why](../decisions/0013-no-baked-oauth-client-ids.md)); to use Google Drive sync or Sign in with Google, register your own. Moved from the README.


On the web, Settings → Your folder → **Connect Google Drive** keeps your library in a `Utopia` folder in Drive, through Drive's own API (`packages/runtime/session/drive.ts`). It asks only for `drive.file`: Utopia sees the files it made, nothing else in your Drive (so files you add to that folder on drive.google.com stay invisible to it). The access token lives in memory for an hour; a sync renews it, and after a reload the Sync button may show Google's window again. Phones sign in through the system browser (`expo-auth-session`, `packages/runtime/session/googleNative.ts`): that needs a native rebuild. The same sign-in powers Settings → Storage → **Your Google account**: the end-to-end encrypted sync as one hidden file in Drive's app folder (`drive.appdata`), with an opt-in passkey (WebAuthn PRF) so a new device needs no code ([Storage](../guide/storage.md#your-google-account)).

Scope tiers: `drive.file` and `drive.appdata` are non-sensitive (no review); sensitive ones such as Calendar need Google's free verification (Utopia asks for none today); restricted scopes need a paid yearly security assessment, so Utopia never asks for them: use your own client JSON (Settings → Connections) for those.

The button stays off until the app has a Google OAuth client id. Ids are public; there is no client secret anywhere. To make them (free):

1. [console.cloud.google.com](https://console.cloud.google.com/) → project picker → **New project** (e.g. `Utopia`) → **Create**, then select it.
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **Google Auth Platform → Branding** → **Get started**: app name `Utopia`, your support email → **Audience: External** → contact email → agree → **Create**.
4. **Google Auth Platform → Data Access → Add or remove scopes** → tick `.../auth/drive.file` and `.../auth/drive.appdata` → **Update** → **Save**. Both are non-sensitive: no verification review.
5. **Google Auth Platform → Audience**: while the app is in **Testing**, add your Google account under **Test users** (only listed accounts can sign in). **Publish app** to let anyone sign in.
6. **Google Auth Platform → Clients → Create client**:
   - **Web application**, name `Utopia web`. **Authorized JavaScript origins**: `https://apps.thetechcruise.com`, plus `http://localhost` and `http://localhost:8081` for `npm run web`. No redirect URIs (the popup flow doesn't use them). **Create**, copy the **Client ID**. Ignore the client secret it shows: don't copy it anywhere.
   - **iOS**, bundle ID `dev.utopia.app`: phones sign in with it and come back on `dev.utopia.app:/oauth`. **Android**, package `dev.utopia.app` with the SHA-1 of the signing key (`keytool -list -v -keystore <your keystore>`), then **Advanced settings → Enable custom URI scheme**; or use the iOS client on Android too. Same project, so every device sees the same files.
7. Put the ids in `app.json` → `expo.extra.googleClientId` (`web`, `ios`, `android`) and rebuild. Metro caches the old app.json in the bundle, so clear it once: `npx expo export -p web --clear`, then `npm run build:web`.

The web build's content policy (`scripts/pwa.mjs`) lets in exactly one outside script, `https://accounts.google.com/gsi/client`, loaded only when someone connects Drive.
