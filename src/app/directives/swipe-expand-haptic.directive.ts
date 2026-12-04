import { Directive, ElementRef, HostListener, NgZone, OnDestroy, OnInit, inject } from '@angular/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Plays a haptic impact when an `ion-item-options` is swiped open far enough to activate its
 * expandable option: once while dragging, as soon as the threshold is crossed, and again
 * when the finger is lifted (Ionic emits `ionSwipe` at that point).
 */
@Directive({
  selector: 'ion-item-options[appSwipeExpandHaptic]',
})
export class SwipeExpandHapticDirective implements OnInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private observer?: MutationObserver;

  ngOnInit(): void {
    const sliding = this.host.closest('ion-item-sliding');
    if (!sliding) {
      return;
    }

    // Ionic only adds this class to the sliding item while the swipe is past the expand threshold.
    const activeClass = this.host.getAttribute('side') === 'start' ? 'item-sliding-active-swipe-start' : 'item-sliding-active-swipe-end';
    let wasActive = sliding.classList.contains(activeClass);

    this.zone.runOutsideAngular(() => {
      this.observer = new MutationObserver(() => {
        const isActive = sliding.classList.contains(activeClass);
        if (isActive && !wasActive) {
          void Haptics.impact({ style: ImpactStyle.Light });
        }
        wasActive = isActive;
      });
      this.observer.observe(sliding, { attributes: true, attributeFilter: ['class'] });
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  @HostListener('ionSwipe')
  onSwipeExpand(): void {
    void Haptics.notification({ type: NotificationType.Warning });
  }
}
