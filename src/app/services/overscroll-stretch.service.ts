import { Injectable, NgZone, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';

const MAX_EXTRA_SCALE = 0.06;
const STRETCH_DISTANCE_PX = 300;
const EDGE_TOLERANCE_PX = 1;
const AXIS_LOCK_PX = 8;

/**
 * Recreates the Android overscroll stretch on ion-content only (pages and modals).
 * The native WebView stretch is disabled in MainActivity because it also stretches
 * the header and the tab bar.
 */
@Injectable({ providedIn: 'root' })
export class OverscrollStretchService {
  private readonly zone = inject(NgZone);

  private initialized = false;
  private scrollEl: HTMLElement | null = null;
  private lastY = 0;
  private pull = 0;
  private startX = 0;
  private startY = 0;
  private axis: 'pending' | 'horizontal' | 'vertical' = 'vertical';

  init(): void {
    if (this.initialized || Capacitor.getPlatform() !== 'android') {
      return;
    }
    this.initialized = true;

    this.zone.runOutsideAngular(() => {
      document.addEventListener('touchstart', this.onTouchStart, { passive: true });
      document.addEventListener('touchmove', this.onTouchMove, { passive: false });
      document.addEventListener('touchend', this.onTouchEnd, { passive: true });
      document.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
    });
  }

  private readonly onTouchStart = (event: TouchEvent): void => {
    const content = (event.target as Element | null)?.closest('ion-content:not(.chart-content)');
    this.scrollEl = content?.shadowRoot?.querySelector<HTMLElement>('.inner-scroll') ?? null;
    this.lastY = event.touches[0].clientY;
    this.startX = event.touches[0].clientX;
    this.startY = this.lastY;
    this.pull = 0;
    this.axis = (event.target as Element | null)?.closest('ion-item-sliding') ? 'pending' : 'vertical';

    if (this.scrollEl) {
      this.scrollEl.style.transition = 'none';
    }
  };

  private readonly onTouchMove = (event: TouchEvent): void => {
    const scrollEl = this.scrollEl;
    if (!scrollEl) {
      return;
    }

    const { clientX: x, clientY: y } = event.touches[0];
    const dy = y - this.lastY;
    this.lastY = y;

    // Gestures starting on a sliding item are locked to an axis so that swiping
    // the item options never stretches the content.
    if (this.axis === 'pending') {
      const totalX = Math.abs(x - this.startX);
      const totalY = Math.abs(y - this.startY);
      if (Math.max(totalX, totalY) < AXIS_LOCK_PX) {
        return;
      }
      this.axis = totalX > totalY ? 'horizontal' : 'vertical';
    }

    if (this.axis === 'horizontal') {
      return;
    }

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
