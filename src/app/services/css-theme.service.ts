import { Injectable, computed, signal } from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';

const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

@Injectable({ providedIn: 'root' })
export class CssThemeService {
  private readonly THEME_KEY = 'wt-theme-mode';
  private readonly systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  private readonly _preference = signal<ThemePreference>(this.loadPreference());
  private readonly _systemPrefersDark = signal<boolean>(this.systemDarkQuery.matches);
  private readonly _isDarkMode = computed(() => {
    const preference = this._preference();
    return preference === 'system' ? this._systemPrefersDark() : preference === 'dark';
  });

  readonly themePreference = this._preference.asReadonly();

  constructor() {
    this.systemDarkQuery.addEventListener('change', (event) => this._systemPrefersDark.set(event.matches));
  }

  isDarkMode(): boolean {
    return this._isDarkMode();
  }

  setThemePreference(preference: ThemePreference): void {
    this._preference.set(preference);
    localStorage.setItem(this.THEME_KEY, preference);
  }

  private loadPreference(): ThemePreference {
    const saved = localStorage.getItem(this.THEME_KEY) as ThemePreference | null;
    return saved !== null && THEME_PREFERENCES.includes(saved) ? saved : 'system';
  }

  themeVar(name: string, fallback: string): string {
    return getComputedStyle(document.body).getPropertyValue(name).trim() || fallback;
  }

  rgbaVar(name: string, alpha: number, fallbackRgb: string): string {
    return `rgba(${this.themeVar(name, fallbackRgb)}, ${alpha})`;
  }
}
