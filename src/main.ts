import { bootstrapApplication } from '@angular/platform-browser';
import { RouteReuseStrategy, provideRouter, withPreloading, PreloadAllModules } from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { defineCustomElements as jeepSqlite } from 'jeep-sqlite/loader';
import * as Sentry from '@sentry/capacitor';
import * as SentryAngular from '@sentry/angular';
import { routes } from './app/app.routes';
import { AppComponent } from './app/app.component';
import { Capacitor } from '@capacitor/core';
import { ErrorHandler, provideAppInitializer, inject } from '@angular/core';
import { DatabaseService } from './app/services/db/database.service';
import { environment } from './environments/environment';
import { isCrashReportingEnabled } from './app/utils/telemetry-consent.util';
import { hideStartupSplash } from './app/utils/startup-splash.util';
import { navigationAnimation } from './app/utils/navigation-animation.util';
import pkg from '../package.json';

const [major, minor, patch] = pkg.version.split('.').map(Number);
// dist mirrors the Android versionCode from scripts/sync-android-version.mjs
const buildDist = String(major * 10000 + minor * 100 + patch);

Sentry.init(
  {
    dsn: environment.sentryDsn,
    enabled: environment.production && isCrashReportingEnabled(), // no events from dev builds or opted-out users
    environment: environment.production ? 'production' : 'development',
    integrations: [SentryAngular.captureConsoleIntegration({ levels: ['error'] })],
    release: `weightphase@${pkg.version}`, // must match what you use when uploading source maps
    dist: buildDist,                      // same rule
    sendDefaultPii: false,
    tracesSampleRate: 0,                  // performance tracing off until you want it
    beforeBreadcrumb(breadcrumb) {
      // Debug/log console breadcrumbs include weight values, so drop them.
      if (breadcrumb.category === 'console' && breadcrumb.level !== 'warning' && breadcrumb.level !== 'error') {
        return null;
      }
      return breadcrumb;
    },
    beforeSend(event) {
      if (!isCrashReportingEnabled()) return null;
      // last chance to scrub anything sensitive
      delete event.user?.email;
      delete event.request?.cookies;
      return event;
    },
  },
  SentryAngular.init,
);

// Android emulator user agents include the virtual device model (e.g. "sdk_gphone64_x86_64").
const isAndroidEmulator = /sdk_gphone|Android SDK built for|emulator/i.test(navigator.userAgent);

if (!environment.production && !isAndroidEmulator) {
  // Dev-only safe-area overrides for testing layout without a notched device.
  document.documentElement.style.setProperty('--ion-safe-area-top', '20px');
  document.documentElement.style.setProperty('--ion-safe-area-bottom', '24px');
}

if (Capacitor.getPlatform() === 'web') {
  jeepSqlite(window);

  const jeepSqliteElem = document.createElement('jeep-sqlite') as HTMLElement & { autoSave: boolean };
  // Saves every write to IndexedDB so the Jeep SQLite Browser extension sees changes.
  jeepSqliteElem.autoSave = !environment.production;
  document.body.appendChild(jeepSqliteElem);
}

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    {
      provide: ErrorHandler,
      useValue: SentryAngular.createErrorHandler({
        showDialog: false, // don't pop Sentry's user-feedback dialog
        logErrors: false, // turned off so errors aren't reported twice (captureException + captureConsoleIntegration)
      }),
    },
    provideIonicAngular({ navAnimation: navigationAnimation }),
    provideRouter(routes, withPreloading(PreloadAllModules)),
    provideAppInitializer(() => {
      const dbService = inject(DatabaseService);
      return dbService.initializePlugin();
    }),
  ],
}).then(hideStartupSplash);
