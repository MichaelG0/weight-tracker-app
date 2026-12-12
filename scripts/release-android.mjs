// Builds the WeightPhase Android App Bundle and uploads matching source maps to Sentry.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';

function run(command, args, options = {}) {
    const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: isWindows, ...options });
    if (result.status !== 0) {
        throw new Error(`${command} ${args.join(' ')} failed (exit code ${result.status})`);
    }
}

function findSentry() {
    if (spawnSync('sentry', ['--version'], { shell: isWindows }).status === 0) return 'sentry';
    const local = join(homedir(), '.local', 'bin', isWindows ? 'sentry.exe' : 'sentry');
    if (existsSync(local)) return local;
    throw new Error('Sentry CLI not found. Install it or add it to PATH.');
}

function removeSourceMaps(dir) {
    if (!existsSync(dir)) return;
    const maps = readdirSync(dir, { recursive: true }).filter((file) => file.endsWith('.map'));
    for (const file of maps) unlinkSync(join(dir, file));
    console.log(`Removed ${maps.length} .map file(s) from ${dir}`);
}

function verifyArchive(file) {
    if (!existsSync(file)) throw new Error(`Not found: ${file}`);

    // The JDK's jar tool lists the archive; the Android build already requires it.
    const listing = spawnSync('jar', ['tf', file], { encoding: 'utf8', shell: isWindows });
    if (listing.status !== 0) throw new Error('Could not list archive contents (is the JDK on PATH?)');
    const entries = listing.stdout.split(/\r?\n/);
    const mapCount = entries.filter((entry) => entry.endsWith('.map')).length;
    // v1 (JAR) signatures live in META-INF; APKs signed with v2+ only carry the APK Signing Block instead.
    const jarSigned = entries.some((entry) => /^META-INF\/.*\.(RSA|DSA|EC)$/.test(entry));
    const v2Signed = file.endsWith('.apk') && readFileSync(file).includes('APK Sig Block 42');

    if (mapCount > 0) throw new Error(`${file} still contains ${mapCount} .map file(s)`);
    if (!jarSigned && !v2Signed) throw new Error(`${file} is not signed; check the release signing config in ~/.gradle/gradle.properties`);
}

function main() {
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const [major, minor, patch] = version.split('.').map(Number);
    const dist = String(major * 10000 + minor * 100 + patch);
    const release = `weightphase@${version}`;
    const sentry = findSentry();
    // Fail before any build output is touched, not at the upload step.
    if (spawnSync(sentry, ['auth', 'status'], { shell: isWindows }).status !== 0) {
        throw new Error('Sentry CLI is not authenticated. Run "sentry auth login" or set SENTRY_AUTH_TOKEN.');
    }

    const outputs = join(root, 'android', 'app', 'build', 'outputs');
    const apk = join(outputs, 'apk', 'release', 'app-release.apk');
    const aab = join(outputs, 'bundle', 'release', 'app-release.aab');

    // One build: the same www/ output is uploaded to Sentry and packaged below.
    const steps = [
        // Sets versionName/versionCode in android/app/build.gradle from package.json.
        ['Sync Android version', () => run('npm', ['run', 'android:version'])],
        ['Build web app', () => run('npm', ['run', 'build'])],
        ['Inject Debug IDs', () => run(sentry, ['sourcemaps', 'inject', 'www'])],
        // Register the release so the uploaded source maps are linked to it.
        ['Create Sentry release', () => {
            const orgRelease = `weightphase/${release}`;
            if (spawnSync(sentry, ['release', 'view', orgRelease], { shell: isWindows }).status === 0) {
                console.log(`${release} already exists`);
                return;
            }
            run(sentry, ['release', 'create', orgRelease, '--project', 'weightphase']);
        }],
        ['Upload source maps', () =>
            run(sentry, ['sourcemaps', 'upload', 'www', '--org', 'weightphase', '--project', 'weightphase',
                '--release', release, '--dist', dist, '--no-wait'])],
        // Maps are uploaded, so they must not ship inside the app.
        ['Remove source maps from www', () => removeSourceMaps(join(root, 'www'))],
        ['Sync Capacitor', () => run('npx', ['cap', 'sync', 'android'])],
        ['Remove source maps from Android assets', () =>
            removeSourceMaps(join(root, 'android', 'app', 'src', 'main', 'assets', 'public'))],
        ['Build signed APK and App Bundle', () =>
            run(join(root, 'android', isWindows ? 'gradlew.bat' : 'gradlew'), ['assembleRelease', 'bundleRelease'],
                { cwd: join(root, 'android') })],
        ['Verify APK', () => verifyArchive(apk)],
        ['Verify App Bundle', () => verifyArchive(aab)],
    ];

    console.log(`Releasing ${release} (dist ${dist})`);
    steps.forEach(([name, action], index) => {
        console.log(`\n[${index + 1}/${steps.length}] ${name}`);
        action();
    });

    console.log(`\nDone:\n  ${apk}\n  ${aab}`);
}

try {
    main();
} catch (error) {
    console.error(error.message);
    process.exit(1);
}
