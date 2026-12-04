import { Component, effect, inject, ChangeDetectionStrategy } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { CssThemeService } from './services/css-theme.service';
import { OverscrollStretchService } from './services/overscroll-stretch.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
  private readonly cssThemeService = inject(CssThemeService);
  private readonly overscrollStretchService = inject(OverscrollStretchService);

  constructor() {
    this.initializeTheme();
    this.overscrollStretchService.init();

    effect(() => {
      const isDark = this.cssThemeService.isDarkMode();
      if (isDark) {
        document.body.classList.add('ion-palette-dark');
        localStorage.setItem(this.cssThemeService.getThemeKey(), 'dark');
      } else {
        document.body.classList.remove('ion-palette-dark');
        localStorage.setItem(this.cssThemeService.getThemeKey(), 'light');
      }
      this.updateStatusBarStyle(isDark);
    });
  }

  private updateStatusBarStyle(isDark: boolean) {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    // Style.Dark = light icons/text for dark backgrounds
    void StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
  }

  private initializeTheme() {
    const saved = localStorage.getItem(this.cssThemeService.getThemeKey());
    // Default to dark if not set, or use saved preference
    const isDark = saved === null ? false : saved === 'dark';
    this.cssThemeService.toggleTheme(isDark);
  }
}
