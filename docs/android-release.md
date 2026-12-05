# Android Release Guide

This guide covers building an Android APK or App Bundle for Weight Tracker.

## 1. Set the app version

Set `version` in [package.json](../package.json) (`MAJOR.MINOR.PATCH`), then copy it into the Android project:

```bash
npm run android:version
```

This writes `versionName` and `versionCode` (`major * 10000 + minor * 100 + patch`) into `android/app/build.gradle`. Every release needs a new version, because Android rejects an update with a `versionCode` that isn't higher than the installed one.

## 2. Build the web app and sync Capacitor

```bash
npm run build
npx cap sync android
```

## 3. Create a signing keystore (first release only)

```bash
keytool -genkeypair -v -keystore C:/path/outside/repo/weight-tracker-release.jks -alias weight-tracker -keyalg RSA -keysize 2048 -validity 10000
```

Keep the keystore and its passwords outside the repository. Losing the keystore means you can't publish updates to the same app listing.

## 4. Configure signing

Add the passwords to `~/.gradle/gradle.properties` (not the project):

```properties
RELEASE_STORE_FILE=C:/path/outside/repo/weight-tracker-release.jks
RELEASE_STORE_PASSWORD=your-store-password
RELEASE_KEY_ALIAS=weight-tracker
RELEASE_KEY_PASSWORD=your-key-password
```

Then add a `signingConfigs` block to `android/app/build.gradle` and reference it from the `release` build type:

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

## 5. Build the release

```bash
cd android
./gradlew.bat assembleRelease
```

The signed APK is written to `android/app/build/outputs/apk/release/app-release.apk`. For the Play Store, build an Android App Bundle instead with `./gradlew.bat bundleRelease`, which writes `android/app/build/outputs/bundle/release/app-release.aab`.

Debug builds (`assembleDebug`) are signed with the automatically generated debug keystore and don't need any of the steps above.

```bash
npm run android:debug
```

This runs `npm run build`, `npx cap sync android`, and `assembleDebug`.

## 6. Tag the release

```bash
git tag v1.0.0
git push origin v1.0.0
```

The `android/` folder is committed, but `android/local.properties` and the build output are ignored by [android/.gitignore](../android/.gitignore). Never commit keystore files or passwords.
