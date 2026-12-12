# Android Release Guide

This guide covers building a debug APK and creating a signed Android release for WeightPhase. The release script builds both an APK and an Android App Bundle (AAB), uploads matching source maps to Sentry, and verifies the generated artifacts.

## 1. Set the app version

Update the `version` field in [`package.json`](../package.json) using the `MAJOR.MINOR.PATCH` format.

Synchronize the version with the Android project:

```bash
npm run android:version
```

This updates `versionName` and `versionCode` in `android/app/build.gradle`.

The `versionCode` is calculated using:

```text
major * 10000 + minor * 100 + patch
```

Every release must have a higher `versionCode` than the previously published version. Android uses this value to determine whether an installed app can be updated.

The `release:android` script runs this version synchronization automatically, so you do not need to run it separately before a release.

## 2. Configure Android release signing

A signing keystore is required for release builds. Create one outside the repository (first release only):

```bash
keytool -genkeypair -v -keystore C:/path/outside/repo/weightphase-upload.jks -alias weightphase-upload -keyalg RSA -keysize 2048 -validity 10000
```

Keep the keystore secure and backed up. Losing it may prevent you from publishing updates to the same app listing.

Add the signing credentials to your user-level Gradle properties file:

`~/.gradle/gradle.properties`

```properties
RELEASE_STORE_FILE=C:/path/outside/repo/weightphase-upload.jks
RELEASE_STORE_PASSWORD=your-store-password
RELEASE_KEY_ALIAS=weightphase-upload
RELEASE_KEY_PASSWORD=your-key-password
```

Do not commit this file or expose the passwords.

Configure release signing in `android/app/build.gradle`:

```gradle
android {
    signingConfigs {
        release {
            storeFile file(RELEASE_STORE_FILE)
            storePassword RELEASE_STORE_PASSWORD
            keyAlias RELEASE_KEY_ALIAS
            keyPassword RELEASE_KEY_PASSWORD
        }
    }

    buildTypes {
        release {
            signingConfig signingConfigs.release
        }
    }
}
```

Debug builds use the automatically generated debug keystore and do not require these signing credentials.

## 3. Configure Sentry

The release script uploads JavaScript source maps to Sentry so production errors can be symbolicated against the matching application release.

Before running a release, make sure:

- The Sentry CLI is installed.
- The `sentry` executable is available in `PATH` or at `~/.local/bin/sentry` (or `sentry.exe` on Windows).
- The Sentry CLI is authenticated.

Authenticate interactively:

```bash
sentry auth login
```

Alternatively, provide a `SENTRY_AUTH_TOKEN` environment variable.

Verify authentication:

```bash
sentry auth status
```

The script uses the following Sentry configuration:

| Setting | Value |
|---|---|
| Organization | `weightphase` |
| Project | `weightphase` |
| Release | `weightphase@MAJOR.MINOR.PATCH` |
| Distribution | `major * 10000 + minor * 100 + patch` |

The release identifier and distribution are generated automatically from `package.json`.

## 4. Build a debug APK

Run:

```bash
npm run android:assembleDebug
```

This automatically:

1. Builds the web application using `npm run build`.
2. Synchronizes the web assets with Android using `npx cap sync android`.
3. Builds the Android debug APK using Gradle.

Output:

`android/app/build/outputs/apk/debug/app-debug.apk`

Debug builds use the debug keystore and do not require Sentry authentication or release signing credentials.

## 5. Create an Android release

Run the complete release workflow with:

```bash
npm run release:android
```

This script handles the entire release process automatically.

### Release workflow

The script performs the following steps:

1. **Validate Sentry authentication** – Checks that the Sentry CLI is installed and authenticated before starting the build.
2. **Synchronize Android version** – Updates `versionName` and `versionCode` from `package.json`.
3. **Build the web application** – Runs `npm run build` to generate the production web assets.
4. **Inject Debug IDs** – Uses Sentry CLI to inject Debug IDs into the generated source maps.
5. **Create the Sentry release** – Registers `weightphase@MAJOR.MINOR.PATCH` in Sentry. If the release already exists, this step is skipped. Uploading source maps does not reliably create the release record, so this step must run first.
6. **Upload source maps** – Uploads the matching source maps to the configured Sentry organization and project, using the generated release and distribution identifiers.
7. **Remove source maps from web assets** – Deletes `.map` files from `www` after uploading them.
8. **Synchronize Capacitor** – Runs `npx cap sync android` to copy the production assets into the Android project.
9. **Remove source maps from Android assets** – Ensures `.map` files are not included in the packaged application.
10. **Build signed AAB and APK artifacts** – Runs both Gradle tasks:
    - `assembleRelease`
    - `bundleRelease`
11. **Verify the APK** – Checks that the APK exists, contains no source maps, and has a valid recognized signing structure.
12. **Verify the App Bundle** – Checks that the AAB exists, contains no source maps, and has a JAR signature.

### Generated files

<text>**Signed APK**</text>

`android/app/build/outputs/apk/release/app-release.apk`

<text>**Android App Bundle**</text>

`android/app/build/outputs/bundle/release/app-release.aab`

The APK can be distributed directly, while the AAB is the recommended format for Google Play Store uploads.

The script only completes successfully after both artifacts pass verification.

## 6. Source map handling

Source maps are uploaded to Sentry before the Android build.

The release script then removes `.map` files from:

- `www/`
- `android/app/src/main/assets/public/`

This ensures source maps are available in Sentry for debugging production errors but are not shipped inside the Android application.

The Sentry upload uses `--no-wait`, so the CLI does not wait for server-side processing to finish before continuing with the build.

## 7. Tag the release

After the release has been built and tested, create and push a Git tag matching the application version:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Replace `v1.0.0` with the actual release version.

## 8. Repository notes

The `android/` folder is committed to the repository.

The following files and directories should remain ignored:

- `android/local.properties`
- Android build output directories.
- Keystore files and signing credentials.

See [`android/.gitignore`](../android/.gitignore) for the Android-specific ignore rules.

Never commit keystore files, passwords, Sentry authentication tokens, or other sensitive credentials.

## Available Android npm scripts

| Script | Description |
|---|---|
| `npm run android:version` | Synchronizes the app version from `package.json` into the Android project. |
| `npm run android:assembleDebug` | Builds the web application, synchronizes Capacitor, and creates a debug APK. |
| `npm run release:android` | Runs the complete release workflow: version synchronization, production build, Sentry source-map upload, source-map cleanup, signed APK and AAB builds, and artifact verification. |

## Recommended commands

**For local Android testing:**

```bash
npm run android:assembleDebug
```

**For a production release:**

```bash
npm run release:android
```

The production release command is the single entry point for creating and verifying both Android (AAB) and APK release artifacts.