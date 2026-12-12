# Android Release Guide

This guide covers building a debug APK, release APK, or Android App Bundle (AAB) for WeightPhase using the npm scripts defined in `package.json`.

## 1. Set the app version

Update the `version` field in [`package.json`](../package.json) using the `MAJOR.MINOR.PATCH` format.

Then run:

```bash
npm run android:version
```

This synchronizes the version from `package.json` into `android/app/build.gradle`, setting:

- `versionName` to the package version.
- `versionCode` using the formula `major * 10000 + minor * 100 + patch`.

Every release must have a higher `versionCode` than the previously published version. Android uses this value to determine whether an app update is newer.

## 2. Create a signing keystore (first release only)

A signing keystore is required for release builds. Create one outside the repository:

```bash
keytool -genkeypair -v -keystore C:/path/outside/repo/weightphase-upload.jks -alias weightphase-upload -keyalg RSA -keysize 2048 -validity 10000
```

Keep the keystore and its passwords secure and backed up. Losing the keystore may prevent you from publishing updates to the same app listing.

Debug builds do not require this keystore.

## 3. Configure release signing

Add the signing credentials to your user-level Gradle properties file:

`~/.gradle/gradle.properties`

```properties
RELEASE_STORE_FILE=C:/path/outside/repo/weightphase-upload.jks
RELEASE_STORE_PASSWORD=your-store-password
RELEASE_KEY_ALIAS=weightphase-upload
RELEASE_KEY_PASSWORD=your-key-password
```

Do not commit this file or expose the passwords.

Add the following signing configuration to `android/app/build.gradle`:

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

## 4. Build the Android app

The npm scripts automatically run:

1. `npm run build`
2. `npx cap sync android`
3. The requested Gradle build task.

You do not need to run these steps manually.

### Debug APK

Run:

```bash
npm run android:assembleDebug
```

Output:

`android/app/build/outputs/apk/debug/app-debug.apk`

Debug builds use the automatically generated debug keystore.

### Release APK

Run:

```bash
npm run android:assembleRelease
```

Output:

`android/app/build/outputs/apk/release/app-release.apk`

This creates a release APK using the configured release signing credentials.

### Release Android App Bundle

For Google Play Store uploads, build an Android App Bundle:

```bash
npm run android:bundleRelease
```

Output:

`android/app/build/outputs/bundle/release/app-release.aab`

The AAB is the recommended format for publishing through Google Play.

## 5. Tag the release

After building and testing the release, create and push a Git tag matching the app version:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Replace `v1.0.0` with the actual release version.

## 6. Repository notes

The `android/` folder is committed to the repository.

The following files and directories should remain ignored:

- `android/local.properties`
- Android build output directories.
- Keystore files and signing credentials.

See [`android/.gitignore`](../android/.gitignore) for the Android-specific ignore rules.

**Important:** Never commit keystore files, passwords, or other signing credentials to the repository.

## Available Android npm scripts

| Script | Description |
|---|---|
| `npm run android:version` | Synchronizes the app version with the Android project. |
| `npm run android:assembleDebug` | Builds the web app, syncs Capacitor, and creates a debug APK. |
| `npm run android:assembleRelease` | Builds the web app, syncs Capacitor, and creates a signed release APK. |
| `npm run android:bundleRelease` | Builds the web app, syncs Capacitor, and creates a release AAB. |