import { Directive, HostListener } from '@angular/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/**
 * Plays a haptic impact when an `ion-item-options` is swiped open far enough to activate its
 * expandable option (Ionic emits `ionSwipe` at that point).
 */
@Directive({
  selector: 'ion-item-options[appSwipeExpandHaptic]',
})
export class SwipeExpandHapticDirective {
  @HostListener('ionSwipe')
  onSwipeExpand(): void {
    void Haptics.impact({ style: ImpactStyle.Medium });
  }
}
