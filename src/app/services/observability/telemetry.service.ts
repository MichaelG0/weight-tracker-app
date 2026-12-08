import { Injectable } from '@angular/core';
import * as SentryAngular from '@sentry/angular';
import { environment } from 'src/environments/environment';
import { isCrashReportingEnabled, isUsageMetricsEnabled } from 'src/app/utils/telemetry-consent.util';

const SENT_KEY = 'telemetry:stability-ratio-day';

@Injectable({ providedIn: 'root' })
export class TelemetryService {
  stabilityRatio(ratio: number, level: string, noiseFloorKg: number): void {
    if (!environment.production) return; // Sentry is disabled outside production anyway
    if (!isCrashReportingEnabled() || !isUsageMetricsEnabled()) return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(SENT_KEY) === today) return;
      localStorage.setItem(SENT_KEY, today);
    } catch {
      return; // can't dedupe, so don't risk flooding
    }
    SentryAngular.metrics.distribution('stability_ratio', Number(ratio.toFixed(2)), {
      attributes: { level, noise_floor_kg: Number(noiseFloorKg.toFixed(1)) },
    });
  }
}
