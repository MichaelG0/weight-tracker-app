import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** Light tick played each time a wheel moves to a new value through scrolling. */
export function playWheelTick(): void {
  void Haptics.impact({ style: ImpactStyle.Light });
}

/**
 * Tracks smooth scrolls started by tapping a wheel item. Those scrolls fire scroll events for every
 * row they pass through, which must neither change the value nor tick. Scroll events are ignored
 * until the column reaches the tapped row, and any touch on the column cancels the tracking.
 */
export class TapScrollTracker {
  private readonly targets = new Map<HTMLElement, number>();

  scrollTo(column: HTMLElement | undefined, row: number, itemHeight: number): void {
    if (!column) return;
    this.targets.set(column, row);
    column.scrollTo({ top: row * itemHeight, behavior: 'smooth' });
  }

  isTapScroll(column: HTMLElement, row: number): boolean {
    const target = this.targets.get(column);
    if (target === undefined) return false;
    if (row === target) this.targets.delete(column);
    return true;
  }

  cancel(column: HTMLElement): void {
    this.targets.delete(column);
  }
}
