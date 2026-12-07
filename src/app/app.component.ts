import { Component, effect, inject, ChangeDetectionStrategy } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { CssThemeService } from './services/ui/css-theme.service';
import { OverscrollStretchService } from './services/ui/overscroll-stretch.service';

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
    this.overscrollStretchService.init();

    effect(() => {
      const isDark = this.cssThemeService.isDarkMode();
      document.body.classList.toggle('ion-palette-dark', isDark);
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
}
