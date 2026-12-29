import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  OnChanges,
  Output,
  signal,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { playScrollTick } from 'src/app/plugins/keyboard-haptics.plugin';
import { DatabaseService } from 'src/app/services/db/database.service';
import { WeightUnit } from 'src/app/models/domain/weight-unit.model';
import { TapScrollTracker } from 'src/app/utils/wheel-scroll.util';

const ITEM_HEIGHT = 44;
const LBS_PER_STONE = 14;
// Expressed in the picker's own unit, matching the emitted value.
const DEFAULT_WEIGHT: Record<WeightUnit, number> = { kg: 70, lbs: 154, st: 11 };

@Component({
  selector: 'app-weight-picker',
  templateUrl: './weight-picker.component.html',
  styleUrls: ['./weight-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightPickerComponent implements OnChanges {
  private readonly db = inject(DatabaseService);

  @Input() value: number | null = null;
  @Output() weightChange = new EventEmitter<number>();

  @ViewChild('wholeCol') wholeCol?: ElementRef<HTMLElement>;
  @ViewChild('poundsCol') poundsCol?: ElementRef<HTMLElement>;
  @ViewChild('fractionCol') fractionCol?: ElementRef<HTMLElement>;

  readonly unit = this.db.weightUnit;
  readonly isStone = this.db.weightUnit() === 'st';
  private readonly defaultWeight = DEFAULT_WEIGHT[this.db.weightUnit()];
  // Stones are picked as stones + pounds (whole and tenths); the emitted value is still decimal stones.
  private readonly fractionDigits = 1;
  private readonly fractionScale = 10 ** this.fractionDigits;
  private readonly totalScale = this.isStone ? LBS_PER_STONE * this.fractionScale : this.fractionScale;
  private readonly wholeMax = this.db.weightUnit() === 'lbs' ? 2999 : this.isStone ? 199 : 999;
  readonly wholeOptions = Array.from({ length: this.wholeMax + 1 }, (_, i) => i);
  readonly poundsOptions = Array.from({ length: LBS_PER_STONE }, (_, i) => i);
  readonly fractionOptions = Array.from({ length: this.fractionScale }, (_, i) => String(i).padStart(this.fractionDigits, '0'));

  readonly whole = signal(0);
  readonly pounds = signal(0);
  readonly fraction = signal(0);
  private readonly scaled = computed(
    () => (this.whole() * (this.isStone ? LBS_PER_STONE : 1) + this.pounds()) * this.fractionScale + this.fraction(),
  );
  readonly weight = computed(() => this.scaled() / this.totalScale);
  private readonly tapScroll = new TapScrollTracker();

  ngOnChanges(changes: SimpleChanges): void {
    const change = changes['value'];
    if (!change) return;
    const source = change.firstChange ? this.value || this.defaultWeight : this.value;
    if (!source) return;
    const next = Math.round(source * this.totalScale);
    if (next === this.scaled()) return;
    if (this.isStone) {
      const tenthsOfPound = next % this.totalScale;
      this.whole.set(Math.min(Math.floor(next / this.totalScale), this.wholeMax));
      this.pounds.set(Math.floor(tenthsOfPound / this.fractionScale));
      this.fraction.set(tenthsOfPound % this.fractionScale);
    } else {
      this.whole.set(Math.min(Math.floor(next / this.fractionScale), this.wholeMax));
      this.fraction.set(next % this.fractionScale);
    }
    this.scrollToValue();
  }

  // Wheels can only be scrolled once rendered, so the host calls this when it becomes visible.
  scrollToValue(): void {
    if (!this.wholeCol || !this.fractionCol) return;
    this.wholeCol.nativeElement.scrollTop = this.whole() * ITEM_HEIGHT;
    this.fractionCol.nativeElement.scrollTop = this.fraction() * ITEM_HEIGHT;
    if (this.poundsCol) this.poundsCol.nativeElement.scrollTop = this.pounds() * ITEM_HEIGHT;
  }

  onWholeScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const index = this.indexFromScroll(el, this.wholeMax);
    if (this.tapScroll.isTapScroll(el, index)) return;
    this.setWhole(index);
  }

  onPoundsScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const index = this.indexFromScroll(el, LBS_PER_STONE - 1);
    if (this.tapScroll.isTapScroll(el, index)) return;
    this.setPounds(index);
  }

  onFractionScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const index = this.indexFromScroll(el, this.fractionScale - 1);
    if (this.tapScroll.isTapScroll(el, index)) return;
    this.setFraction(index);
  }

  onColumnPointerDown(event: Event): void {
    event.stopPropagation();
    this.tapScroll.cancel(event.currentTarget as HTMLElement);
  }

  selectWhole(index: number): void {
    this.setWhole(index);
    this.tapScroll.scrollTo(this.wholeCol?.nativeElement, index, ITEM_HEIGHT);
  }

  selectPounds(index: number): void {
    this.setPounds(index);
    this.tapScroll.scrollTo(this.poundsCol?.nativeElement, index, ITEM_HEIGHT);
  }

  selectFraction(index: number): void {
    this.setFraction(index);
    this.tapScroll.scrollTo(this.fractionCol?.nativeElement, index, ITEM_HEIGHT);
  }

  private setWhole(index: number): void {
    if (index === this.whole()) return;
    this.whole.set(index);
    playScrollTick();
    this.weightChange.emit(this.weight());
  }

  private setPounds(index: number): void {
    if (index === this.pounds()) return;
    this.pounds.set(index);
    playScrollTick();
    this.weightChange.emit(this.weight());
  }

  private setFraction(index: number): void {
    if (index === this.fraction()) return;
    this.fraction.set(index);
    playScrollTick();
    this.weightChange.emit(this.weight());
  }

  private indexFromScroll(el: HTMLElement, max: number): number {
    return Math.min(Math.max(Math.round(el.scrollTop / ITEM_HEIGHT), 0), max);
  }
}
