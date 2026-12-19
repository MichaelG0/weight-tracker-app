import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import {
  IonContent,
  IonIcon,
  IonSegment,
  IonSegmentButton,
  IonCard,
  IonCardContent,
  IonChip,
  IonLabel,
  IonButton,
  ModalController,
  ToastController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { analyticsOutline, informationCircleOutline, flagOutline, addOutline, trashOutline, arrowUndoOutline } from 'ionicons/icons';
import { SetGoalModalComponent } from 'src/app/components/set-goal-modal/set-goal-modal.component';
import { ProfileInfoModalComponent } from 'src/app/components/profile-info-modal/profile-info-modal.component';
import { take } from 'rxjs/operators';
import Chart from 'chart.js/auto';
import zoomPlugin from 'chartjs-plugin-zoom';
import { CssThemeService } from 'src/app/services/ui/css-theme.service';
import { DatabaseService } from 'src/app/services/db/database.service';
import { MS_PER_DAY } from 'src/app/constants/time.constants';
import { Goal } from 'src/app/models/domain/goal.model';
import { WeightEntry } from 'src/app/models/domain/weight-entry.model';
import { WeightUnit } from 'src/app/models/domain/weight-unit.model';
import { kgToUnit, formatWeightDecimal } from 'src/app/utils/unit-conversion.util';
import { todayLocalMidnightDate } from 'src/app/utils/date-converter.util';
import { FormatDatePipe } from '../../../pipes/format-date.pipe';
import { FormatWeightPartsPipe } from '../../../pipes/format-weight-parts.pipe';
import { AppHeaderComponent } from 'src/app/components/app-header/app-header.component';
Chart.register(zoomPlugin);

type RangeMode = 'journey' | 'month' | 'to-goal' | 'history';
interface Pt {
  x: number;
  y: number;
}

interface ViewportState {
  xMin: number;
  xMax: number;
}

interface ChartColors {
  guideLine: string;
  guideBand: string;
  scaleLine: string;
  scaleDot: string;
  scaleDotHover: string;
  scaleDotBorder: string;
  scaleDotBorderHover: string;
  trendLine: string;
  trendBand: string;
  trendDotHover: string;
  trendDotBorderHover: string;
  axisGrid: string;
  axisBorder: string;
  axisTick: string;
}

@Component({
  selector: 'app-progress',
  templateUrl: 'progress.page.html',
  styleUrls: ['progress.page.scss'],
  imports: [
    CommonModule,
    IonContent,
    IonIcon,
    IonSegment,
    IonSegmentButton,
    IonCard,
    IonCardContent,
    IonChip,
    IonLabel,
    IonButton,
    FormatDatePipe,
    FormatWeightPartsPipe,
    AppHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProgressPage {
  private readonly db = inject(DatabaseService);
  private readonly cssTheme = inject(CssThemeService);
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);

  readonly weightChart = viewChild<ElementRef>('weightChart');

  readonly rangeMode = signal<RangeMode>((localStorage.getItem('progress.rangeMode') as RangeMode) || 'journey');
  readonly showDaily = signal<boolean>(localStorage.getItem('progress.showDaily') !== 'false');
  readonly showTrend = signal<boolean>(localStorage.getItem('progress.showTrend') !== 'false');

  readonly allEntries = this.db.entries;
  readonly goals = this.db.goals;
  readonly weightUnit = this.db.weightUnit;
  readonly activeGoal = this.db.activeGoal;
  readonly selectedDateMs = signal<number | null>(null);

  readonly selectedEntry = computed(() => {
    const entries = this.allEntries();
    if (!entries.length) return null;

    const selMs = this.selectedDateMs();
    if (selMs == null) return entries[entries.length - 1]; // default: latest

    // Entries are sorted ascending by dateMs, so binary-search for the first entry at or after selMs
    let lo = 0;
    let hi = entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (entries[mid].dateMs < selMs) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return entries[0];
    if (lo === entries.length) return entries[entries.length - 1];

    // The closest entry is either the one just before or just at selMs (ties go to the earlier one)
    const before = entries[lo - 1];
    const after = entries[lo];
    return selMs - before.dateMs <= after.dateMs - selMs ? before : after;
  });

  readonly historyAvailable = computed(() => {
    const cutoff = this.db.activeOrLastPastGoal()?.startDateMs ?? 0;
    const earliestEntryMs = this.allEntries()[0]?.dateMs ?? Infinity;
    return earliestEntryMs < cutoff || this.goals().some(g => g.startDateMs < cutoff);
  });

  private chart: Chart | null = null;
  private pendingViewport: ViewportState | null = null;
  private hoverFrame: number | null = null;
  private pendingHoverMs: number | null = null;

  constructor() {
    addIcons({ analyticsOutline, informationCircleOutline, flagOutline, addOutline, trashOutline, arrowUndoOutline });

    effect(() => {
      const allEntries = this.allEntries();
      const goals = this.goals();
      const activeOrLastPastGoal = this.db.activeOrLastPastGoal();
      const range = this.rangeMode();
      const showDaily = this.showDaily();
      const showTrend = this.showTrend();
      const unitLbl = this.weightUnit();
      const maintRange = this.db.extendedSettings()?.coaching.maintRange ?? 0;
      const today = todayLocalMidnightDate();
      const todayMs = today.getTime();
      this.cssTheme.isDarkMode(); // Trigger re-render on theme change
      const canvas = this.weightChart()?.nativeElement as HTMLCanvasElement;

      // Filter entries and goals: cut off before the most recent goal's start date (unless 'history')
      let filteredEntries = allEntries;
      let filteredGoals = goals;
      if (range !== 'history' && activeOrLastPastGoal) {
        const cutoff = activeOrLastPastGoal.startDateMs;
        filteredEntries = allEntries.filter(e => e.dateMs >= cutoff);
        filteredGoals = goals.filter(g => g.startDateMs >= cutoff);
      }

      if (!canvas) {
        this.destroyChart();
        return;
      }

      this.renderChart(canvas, filteredEntries, filteredGoals, maintRange, range, showDaily, showTrend, unitLbl, today, todayMs);
    });
  }

  setRange(range: RangeMode): void {
    localStorage.setItem('progress.rangeMode', range);
    this.rangeMode.set(range);
  }

  // ── Goal management ─────────────────────────────────────────────────────────

  async openSetGoal(goal?: Goal): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SetGoalModalComponent,
      componentProps: { goal },
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });
    await modal.present();
  }

  async openTrendInfo(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: ProfileInfoModalComponent,
      componentProps: { topic: 'trend' },
      breakpoints: [0, 1],
      initialBreakpoint: 1,
      handleBehavior: 'cycle',
      cssClass: 'fit-content-breakpoint-modal',
    });
    await modal.present();
  }

  async deleteGoal(goal: Goal): Promise<void> {
    this.db.deleteGoal(goal.id).pipe(take(1)).subscribe();

    const toast = await this.toastCtrl.create({
      message: 'Goal deleted',
      duration: 5000,
      swipeGesture: 'vertical',
      position: 'bottom',
      buttons: [
        {
          text: '\u00A0Undo',
          icon: 'arrow-undo-outline',
          role: 'cancel',
          handler: () => {
            this.db
              .addGoal({
                start_weight_kg: goal.startWeight,
                goal_weight_kg: goal.goalWeight,
                start_date: goal.startDate,
                goal_date: goal.goalDate,
                type: goal.type,
              })
              .pipe(take(1))
              .subscribe();
          },
        },
      ],
    });

    await toast.present();
  }

  toggleShowDaily(): void {
    this.pendingViewport = this.getCurrentViewport();
    this.showDaily.update(v => {
      localStorage.setItem('progress.showDaily', String(!v));
      return !v;
    });
  }

  toggleShowTrend(): void {
    this.pendingViewport = this.getCurrentViewport();
    this.showTrend.update(v => {
      localStorage.setItem('progress.showTrend', String(!v));
      return !v;
    });
  }

  // ── Chart rendering ────────────────────────────────────────────────────────

  private destroyChart(): void {
    this.chart?.destroy();
    this.chart = null;
  }

  private renderChart(
    canvas: HTMLCanvasElement,
    entries: WeightEntry[],
    goals: Goal[],
    maintRange: number,
    range: RangeMode,
    showDaily: boolean,
    showTrend: boolean,
    unitLbl: WeightUnit,
    today: Date,
    todayMs: number,
  ): void {
    const colors: ChartColors = this.getChartColors();

    const dots: Pt[] = entries.map(e => ({ x: e.dateMs, y: e.weight }));
    const trendLine: Pt[] = this.getTrendLine(entries);
    const guideDatasets = this.buildGuideDatasets(goals, colors, maintRange);
    const bounds = this.getBounds(entries, goals, range, maintRange, unitLbl, todayMs);

    const earliestEntryMs = entries.length > 0 ? entries[0].dateMs : Infinity;
    const latestEntryMs = entries.length > 0 ? entries[entries.length - 1].dateMs : 0;
    const activeOrLastPastGoalStartMs = goals.length > 0 ? goals[0].startDateMs : Infinity;
    const latestGoalEndMs = goals.length > 0 ? Math.max(...goals.map(g => g.goalDateMs)) : 0;
    const monthMinMs = range === 'month' ? todayMs - 30 * MS_PER_DAY : Infinity;
    const xMinLimitTemp = Math.min(earliestEntryMs, activeOrLastPastGoalStartMs, monthMinMs);
    const xMinLimit = xMinLimitTemp === Infinity ? todayMs - 30 * MS_PER_DAY : xMinLimitTemp;
    const xMaxLimit = Math.max(latestEntryMs, latestGoalEndMs, todayMs, xMinLimit + 5 * MS_PER_DAY);

    const config = {
      type: 'line',
      data: {
        datasets: [
          ...guideDatasets,
          ...(showDaily
            ? [
                {
                  // ── Scale weight line with dots
                  label: 'Scale',
                  data: dots,
                  borderColor: colors['scaleLine'],
                  backgroundColor: colors['scaleDot'],
                  borderWidth: 2.5,
                  pointRadius: 3,
                  pointHitRadius: 26,
                  pointHoverRadius: 4.5,
                  pointBorderColor: colors['scaleDotBorder'],
                  pointBorderWidth: 2,
                  hoverBackgroundColor: colors['scaleDotHover'],
                  hoverBorderColor: colors['scaleDotBorderHover'],
                  hoverBorderWidth: 2,
                  tension: 0.01,
                  fill: false,
                  clip: { left: 7, top: false, right: false, bottom: false },
                  order: 2,
                } as any,
              ]
            : []),
          ...(showTrend
            ? [
                {
                  // ── Hacker's Diet trend curve
                  label: 'Trend',
                  data: trendLine,
                  borderColor: colors['trendLine'],
                  borderWidth: 3,
                  pointRadius: 0,
                  pointHoverRadius: 4.5,
                  hoverBackgroundColor: colors['trendDotHover'],
                  hoverBorderColor: colors['trendDotBorderHover'],
                  hoverBorderWidth: 2,
                  tension: 0.35,
                  fill: true,
                  backgroundColor: colors['trendBand'],
                  clip: { left: 7, top: false, right: false, bottom: false },
                  order: 1,
                } as any,
              ]
            : []),
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        // Required by the decimation plugin: data is already {x, y} with numeric x
        parsing: false,
        animation: { duration: 300 },
        interaction: {
          mode: 'nearest',
          axis: 'x',
          intersect: false,
        },
        onClick: (evt: any, _elements: any, chart: any) => this.handleChartInteraction(evt, chart),
        onHover: (evt: any, _elements: any, chart: any) => {
          if (evt.type === 'mouseout') return;
          this.handleChartInteraction(evt, chart);
        },
        scales: {
          x: {
            type: 'linear',
            min: bounds.xMin,
            max: bounds.xMax,
            grid: {
              color: 'transparent',
              tickColor: colors['axisGrid'],
            },
            border: { color: colors['axisBorder'] },
            ticks: {
              color: colors['axisTick'],
              count: 3,
              align: 'end',
              callback: (v: any) => {
                const date = new Date(Number(v));
                const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
                if (date.getFullYear() !== today.getFullYear()) {
                  opts.year = '2-digit';
                }
                return date.toLocaleDateString(undefined, opts);
              },
            },
            afterBuildTicks: (scale: any) => {
              const desiredVisibleCount = 3;
              const targetGeneratedCount = desiredVisibleCount + 1; // one extra, since we drop the first
              // Fallback: if auto-generation produced fewer than needed, build evenly-spaced ticks
              if (scale.ticks.length < targetGeneratedCount) {
                const { min, max } = scale;
                const step = (max - min) / (targetGeneratedCount - 1);
                scale.ticks = Array.from({ length: targetGeneratedCount }, (_, i) => ({
                  value: min + step * i,
                }));
              }
              // Drop the first tick entirely so remaining ticks reclaim its space
              if (scale.ticks.length > 1) {
                scale.ticks.shift();
              }
            },
          },
          y: {
            min: bounds.yMin,
            max: bounds.yMax,
            grid: {
              color: colors['axisGrid'],
              tickColor: 'transparent',
            },
            border: { display: false },
            ticks: {
              precision: unitLbl === 'st' ? undefined : 0,
              color: colors['axisTick'],
              maxTicksLimit: 8,
              callback: (v: number) => formatWeightDecimal(v, unitLbl, -1),
            },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false },
          // Downsamples only the visible range on every update, so zoom and pan stay accurate
          decimation: { enabled: true, algorithm: 'lttb' },
          zoom: {
            limits: {
              x: { min: xMinLimit, max: xMaxLimit, minRange: 5 * MS_PER_DAY },
            },
            zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' },
            pan: { enabled: true, mode: 'x' },
          } as any,
        },
      } as any,
    } as any;

    if (this.chart && this.chart.canvas !== canvas) {
      this.destroyChart();
    }

    if (!this.chart) {
      this.chart = new Chart(canvas, config);
      this.pendingViewport = null;
      return;
    }

    const viewport = this.pendingViewport;
    if (viewport) {
      config.options.scales.x.min = viewport.xMin;
      config.options.scales.x.max = viewport.xMax;
    }

    this.chart.data = config.data;
    this.chart.options = config.options;
    this.chart.update('none');
    this.pendingViewport = null;
  }

  private getCurrentViewport(): ViewportState | null {
    const xScale = this.chart?.scales?.['x'] as any;
    if (!xScale || !Number.isFinite(xScale.min) || !Number.isFinite(xScale.max)) {
      return null;
    }

    return { xMin: xScale.min, xMax: xScale.max };
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private handleChartInteraction(evt: any, chart: any): void {
    if (evt.x == null) return; // e.g. mouseout events have no position
    const xScale = chart.scales['x'];
    const valueMs = xScale.getValueForPixel(evt.x);
    if (!Number.isFinite(valueMs)) return;

    // Coalesce rapid hover events into one signal update per animation frame
    this.pendingHoverMs = valueMs;
    if (this.hoverFrame !== null) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = null;
      if (this.pendingHoverMs !== null) this.selectedDateMs.set(this.pendingHoverMs);
    });
  }

  private getTrendLine(entries: WeightEntry[]): Pt[] {
    return entries.map(p => ({ x: p.dateMs, y: p.trend }));
  }

  private buildGuideDatasets(goals: Goal[], colors: ChartColors, maintRange: number): any[] {
    if (!goals.length) return [];

    const sortedGoals = [...goals].sort((a, b) => a.startDateMs - b.startDateMs);
    const datasets: any[] = [];

    for (const goal of sortedGoals) {
      const startDateMs = goal.startDateMs;
      const goalDateMs = goal.goalDateMs;
      if (!Number.isFinite(goalDateMs) || !Number.isFinite(startDateMs)) continue;

      const startPt: Pt = { x: startDateMs, y: goal.startWeight };

      let dataPts: Pt[];
      if (goal.type === 'Maintenance') {
        dataPts = [
          { x: startDateMs, y: goal.goalWeight },
          { x: goalDateMs, y: goal.goalWeight },
        ];
        // Add band boundaries
        datasets.push({
          label: 'Guide Upper',
          data: [
            { x: startDateMs, y: goal.goalWeight + maintRange },
            { x: goalDateMs, y: goal.goalWeight + maintRange },
          ],
          borderColor: 'transparent',
          borderWidth: 0,
          pointRadius: 0,
          tension: 0,
          fill: false,
          clip: { left: 7, top: false, right: false, bottom: false },
          order: 5,
        });
        datasets.push({
          label: 'Guide Lower',
          data: [
            { x: startDateMs, y: goal.goalWeight - maintRange },
            { x: goalDateMs, y: goal.goalWeight - maintRange },
          ],
          borderColor: 'transparent',
          borderWidth: 0,
          pointRadius: 0,
          tension: 0,
          fill: '-1',
          backgroundColor: colors['guideBand'],
          clip: { left: 7, top: false, right: false, bottom: false },
          order: 6,
        });
      } else {
        dataPts = [startPt, { x: goalDateMs, y: goal.goalWeight }];
      }

      datasets.push({
        label: 'Guide',
        data: dataPts,
        borderColor: colors['guideLine'],
        borderWidth: 1.5,
        borderDash: [8, 5],
        pointRadius: 2,
        pointHitRadius: 20,
        pointBackgroundColor: colors['guideLine'],
        pointBorderColor: colors['guideLine'],
        pointHoverRadius: 4.5,
        tension: 0,
        fill: false,
        clip: { left: 7, top: false, right: false, bottom: false },
        order: 4,
      });
    }

    return datasets;
  }

  private getBounds(
    entries: WeightEntry[],
    goals: Goal[],
    range: RangeMode,
    maintRange: number,
    unitLbl: WeightUnit,
    todayMs: number,
  ): { xMin: number; xMax: number; yMin: number; yMax: number } {
    const weights = entries.map(e => e.weight);
    for (const g of goals) {
      weights.push(g.startWeight);
      if (g.type === 'Maintenance') {
        weights.push(g.goalWeight + maintRange, g.goalWeight - maintRange);
      } else {
        weights.push(g.goalWeight);
      }
    }

    let xMin = todayMs - 30 * MS_PER_DAY;
    let xMax = todayMs;
    const earliestMs = Math.min(...entries.map(e => e.dateMs), ...goals.map(g => g.startDateMs));

    if ((range === 'journey' || range === 'history') && Number.isFinite(earliestMs)) {
      xMin = earliestMs;
    } else if (range === 'to-goal' && goals.length > 0) {
      xMin = goals[0].startDateMs;
      const futureGoals = goals.filter(g => g.goalDateMs >= todayMs);
      xMax = futureGoals.length ? Math.min(...futureGoals.map(g => g.goalDateMs)) : xMax;
    }

    // Ensure the visible range is at least 5 days
    if (xMax - xMin < 5 * MS_PER_DAY) {
      xMax = xMin + 5 * MS_PER_DAY;
    }

    let yMin = weights.length ? Math.min(...weights) : 60;
    let yMax = weights.length ? Math.max(...weights) : 80;

    // Minimum 2kg range
    const minYrange = kgToUnit(2, unitLbl);
    if (yMax - yMin < minYrange) {
      const mid = (yMin + yMax) / 2;
      yMin = mid - minYrange / 2;
      yMax = mid + minYrange / 2;
    }

    return { xMin, xMax, yMin, yMax };
  }

  // ── Chart Colors ─────────────────────────────────────────────────────────────

  private getChartColors(): ChartColors {
    const scaleLineColor = this.cssTheme.isDarkMode()
      ? this.cssTheme.themeVar('--ion-color-tertiary-shade', '6, 182, 212')
      : this.cssTheme.themeVar('--ion-color-tertiary-tint', '6, 182, 212');

    const trendLineColor = this.cssTheme.isDarkMode()
      ? this.cssTheme.themeVar('--ion-color-secondary-tint', '99, 102, 241')
      : this.cssTheme.themeVar('--ion-color-secondary-shade', '99, 102, 241');

    return {
      guideLine: this.cssTheme.rgbaVar('--ion-color-primary-rgb', 0.35, '0, 179, 155'),
      guideBand: this.cssTheme.rgbaVar('--ion-color-primary-rgb', 0.1, '0, 179, 155'),
      scaleLine: scaleLineColor,
      scaleDot: this.cssTheme.themeVar('--ion-color-step-150', '216, 223, 233'),
      scaleDotHover: scaleLineColor,
      scaleDotBorder: scaleLineColor,
      scaleDotBorderHover: scaleLineColor,
      trendLine: trendLineColor,
      trendBand: this.cssTheme.rgbaVar('--ion-color-secondary-rgb', 0.075, '99, 102, 241'),
      trendDotHover: trendLineColor,
      trendDotBorderHover: trendLineColor,
      axisGrid: this.cssTheme.rgbaVar('--ion-text-color-rgb', 0.1, '15, 23, 42'),
      axisBorder: this.cssTheme.rgbaVar('--ion-text-color-rgb', 0.2, '15, 23, 42'),
      axisTick: this.cssTheme.rgbaVar('--ion-text-color-rgb', 0.65, '15, 23, 42'),
    };
  }
}
