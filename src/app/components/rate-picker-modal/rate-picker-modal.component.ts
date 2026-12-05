import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, Input, OnInit, signal, ViewChild } from '@angular/core';
import { IonButton, IonButtons, IonHeader, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { playScrollTick } from 'src/app/plugins/keyboard-haptics.plugin';
import { TapScrollTracker } from 'src/app/utils/wheel-scroll.util';

const ITEM_HEIGHT = 44;
const WHOLE_MAX = 9;
const HUNDREDTHS_MAX = 99;

@Component({
  selector: 'app-rate-picker-modal',
  templateUrl: './rate-picker-modal.component.html',
  styleUrls: ['./rate-picker-modal.component.scss'],
  imports: [IonHeader, IonToolbar, IonTitle, IonButton, IonButtons],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RatePickerModalComponent implements OnInit {
  private readonly modalCtrl = inject(ModalController);

  @Input() value: number | null = null;

  @ViewChild('wholeCol') wholeCol!: ElementRef<HTMLElement>;
  @ViewChild('hundredthCol') hundredthCol!: ElementRef<HTMLElement>;

  readonly unit = '%/week';
  readonly wholeOptions = Array.from({ length: WHOLE_MAX + 1 }, (_, i) => i);
  readonly hundredthOptions = Array.from({ length: HUNDREDTHS_MAX + 1 }, (_, i) => String(i).padStart(2, '0'));

  readonly whole = signal(0);
  readonly hundredth = signal(0);
  readonly rate = computed(() => (this.whole() * 100 + this.hundredth()) / 100);
  private readonly tapScroll = new TapScrollTracker();

  ngOnInit(): void {
    const hundredths = Math.round((this.value ?? 0) * 100);
    this.whole.set(Math.min(Math.floor(hundredths / 100), WHOLE_MAX));
    this.hundredth.set(hundredths % 100);
  }

  ionViewDidEnter(): void {
    this.wholeCol.nativeElement.scrollTop = this.whole() * ITEM_HEIGHT;
    this.hundredthCol.nativeElement.scrollTop = this.hundredth() * ITEM_HEIGHT;
  }

  onWholeScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const index = this.indexFromScroll(el, WHOLE_MAX);
    if (this.tapScroll.isTapScroll(el, index)) return;
    this.setWhole(index);
  }

  onHundredthScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const index = this.indexFromScroll(el, HUNDREDTHS_MAX);
    if (this.tapScroll.isTapScroll(el, index)) return;
    this.setHundredth(index);
  }

  onColumnPointerDown(event: Event): void {
    event.stopPropagation();
    this.tapScroll.cancel(event.currentTarget as HTMLElement);
  }

  selectWhole(index: number): void {
    this.setWhole(index);
    this.tapScroll.scrollTo(this.wholeCol.nativeElement, index, ITEM_HEIGHT);
  }

  selectHundredth(index: number): void {
    this.setHundredth(index);
    this.tapScroll.scrollTo(this.hundredthCol.nativeElement, index, ITEM_HEIGHT);
  }

  private setWhole(index: number): void {
    if (index === this.whole()) return;
    this.whole.set(index);
    playScrollTick();
  }

  private setHundredth(index: number): void {
    if (index === this.hundredth()) return;
    this.hundredth.set(index);
    playScrollTick();
  }

  confirm(): void {
    this.modalCtrl.dismiss(this.rate(), 'confirm');
  }

  cancel(): void {
    this.modalCtrl.dismiss(null, 'cancel');
  }

  private indexFromScroll(el: HTMLElement, max: number): number {
    return Math.min(Math.max(Math.round(el.scrollTop / ITEM_HEIGHT), 0), max);
  }
}
