import { Component, ChangeDetectionStrategy, DestroyRef, ElementRef, NgZone, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { pulseOutline, analyticsOutline, personCircleOutline, listOutline } from 'ionicons/icons';

const MAX_EXTRA_SCALE = 0.06;
const STRETCH_DISTANCE_PX = 300;
const EDGE_TOLERANCE_PX = 1;

@Component({
  selector: 'app-tabs',
  templateUrl: 'tabs.page.html',
  styleUrls: ['tabs.page.scss'],
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabsPage {
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);

  private scrollEl: HTMLElement | null = null;
  private lastY = 0;
  private pull = 0;

  constructor() {
    addIcons({ pulseOutline, analyticsOutline, personCircleOutline, listOutline });

    if (Capacitor.getPlatform() === 'android') {
      this.enableContentOverscrollStretch();
    }
  }

  /**
   * Recreates the Android overscroll stretch on the page content only: the native
   * WebView stretch is disabled in MainActivity because it also stretches the
   * header and the tab bar.
   */
  private enableContentOverscrollStretch(): void {
    const host = this.hostEl;

    this.zone.runOutsideAngular(() => {
      host.addEventListener('touchstart', this.onTouchStart, { passive: true });
      host.addEventListener('touchmove', this.onTouchMove, { passive: false });
      host.addEventListener('touchend', this.onTouchEnd, { passive: true });
      host.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
    });

    inject(DestroyRef).onDestroy(() => {
      host.removeEventListener('touchstart', this.onTouchStart);
      host.removeEventListener('touchmove', this.onTouchMove);
      host.removeEventListener('touchend', this.onTouchEnd);
      host.removeEventListener('touchcancel', this.onTouchEnd);
    });
  }

  private readonly onTouchStart = (event: TouchEvent): void => {
    const content = (event.target as Element | null)?.closest('ion-content.tab-content');
    this.scrollEl = content?.shadowRoot?.querySelector<HTMLElement>('.inner-scroll') ?? null;
    this.lastY = event.touches[0].clientY;
    this.pull = 0;

    if (this.scrollEl) {
      this.scrollEl.style.transition = 'none';
    }
  };

  private readonly onTouchMove = (event: TouchEvent): void => {
    const scrollEl = this.scrollEl;
    if (!scrollEl) {
      return;
    }

    const y = event.touches[0].clientY;
    const dy = y - this.lastY;
    this.lastY = y;

    if (this.pull !== 0) {
      const next = this.pull + dy;
      // Finger moved back past the point where the stretch started.
      this.pull = Math.sign(next) === Math.sign(this.pull) ? next : 0;
    } else {
      const atTop = scrollEl.scrollTop <= EDGE_TOLERANCE_PX;
      const atBottom = scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - EDGE_TOLERANCE_PX;

      if ((atTop && dy > 0) || (atBottom && dy < 0)) {
        this.pull = dy;
      }
    }

    if (this.pull !== 0 && event.cancelable) {
      event.preventDefault();
    }

    this.applyStretch(scrollEl);
  };

  private readonly onTouchEnd = (): void => {
    const scrollEl = this.scrollEl;
    if (!scrollEl) {
      return;
    }

    this.pull = 0;
    this.scrollEl = null;
    scrollEl.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
    scrollEl.style.transform = '';
  };

  private applyStretch(scrollEl: HTMLElement): void {
    if (this.pull === 0) {
      scrollEl.style.transform = '';
      return;
    }

    const scale = 1 + MAX_EXTRA_SCALE * (1 - Math.exp(-Math.abs(this.pull) / STRETCH_DISTANCE_PX));
    scrollEl.style.transformOrigin = this.pull > 0 ? 'top center' : 'bottom center';
    scrollEl.style.transform = `scaleY(${scale})`;
  }
}
