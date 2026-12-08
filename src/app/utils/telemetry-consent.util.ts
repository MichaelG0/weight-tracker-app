const CRASH_REPORTS_KEY = 'privacy:crash-reports';
const USAGE_METRICS_KEY = 'privacy:usage-metrics';

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: boolean): void => {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Storage unavailable: the default applies on next launch.
  }
};

/** Crash reports are opt-out: enabled unless the user switched them off. */
export const isCrashReportingEnabled = (): boolean => read(CRASH_REPORTS_KEY) !== '0';

/** Anonymous usage metrics are opt-in: enabled only if the user switched them on. */
export const isUsageMetricsEnabled = (): boolean => read(USAGE_METRICS_KEY) === '1';

export const setCrashReportingEnabled = (enabled: boolean): void => write(CRASH_REPORTS_KEY, enabled);
export const setUsageMetricsEnabled = (enabled: boolean): void => write(USAGE_METRICS_KEY, enabled);
