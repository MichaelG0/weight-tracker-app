import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { IonContent, IonIcon, IonCard, IonCardContent, IonBadge, IonButton, ModalController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addOutline,
  bulbOutline,
  calendarOutline,
  flagOutline,
  flameOutline,
  informationCircleOutline,
  pulseOutline,
  scaleOutline,
  shieldCheckmarkOutline,
  swapVerticalOutline,
  trendingDownOutline,
} from 'ionicons/icons';
import {
  MAINT_FAST_DRIFT_PCT,
  RATE_GOAL_FLAT_PCT,
  RATE_MAX_GAP_FRACTION,
  RATE_NOISE_FLOOR_KG,
  RATE_STALE_AFTER_DAYS,
  RATE_OUTDATED_AFTER_DAYS,
  STABILITY_MIN_SAMPLES,
  STABILITY_WINDOW_DAYS,
  STABILITY_RATIO_MODERATE,
  STABILITY_RATIO_STABLE,
  STABILITY_RATIO_VERY_STABLE,
  RATE_MIN_ENTRIES,
} from '../../../constants/trend.constants';
import { assessRate, estimateWeeklyRate, type RateAssessment, type RateEstimate, rateLookbackDays } from 'src/app/utils/rate-estimate.util';
import { DatabaseService } from 'src/app/services/db/database.service';
import { Goal } from 'src/app/models/domain/goal.model';
import { GoalType } from 'src/app/models/domain/goal-type.model';
import { WeightEntry } from 'src/app/models/domain/weight-entry.model';
import { UserSettingsExtended } from 'src/app/models/domain/user-settings-extended.model';
import { WeightPart } from 'src/app/models/domain/weight-part.model';
import { WeightUnit } from 'src/app/models/domain/weight-unit.model';
import { AppHeaderComponent } from 'src/app/components/app-header/app-header.component';
import { EmptyStateComponent } from 'src/app/components/empty-state/empty-state.component';
import { LogWeightModalComponent } from 'src/app/components/log-weight-modal/log-weight-modal.component';
import { SetGoalModalComponent } from 'src/app/components/set-goal-modal/set-goal-modal.component';
import { ProfileInfoModalComponent } from 'src/app/components/profile-info-modal/profile-info-modal.component';
import { LogService } from 'src/app/services/observability/log.service';
import { formatWeight, kgToUnit, roundWeightNum, unitToKg } from 'src/app/utils/unit-conversion.util';
import { todayLocalMidnightMs, todayLocalMidnightDate } from 'src/app/utils/date-converter.util';
import { ENERGY_PER_KG_KCAL, kcalToSteps, weeklyPctToDailyKcal } from 'src/app/constants/coaching.constants';
import { StabilityLevel } from 'src/app/models/domain/stability-level.model';
import { TelemetryService } from 'src/app/services/observability/telemetry.service';

interface DataQualityVm {
  label: string;
  level: 'rough' | 'high';
}

interface BmiVm {
  value: string;
  category: string;
  tone: 'under' | 'healthy' | 'over' | 'obese';
  markerPercent: number;
}

// [BMI, gauge %] stops; the healthy band takes a larger share of the gauge
const BMI_GAUGE_STOPS: [number, number][] = [
  [15, 0],
  [18.5, 20],
  [25, 60],
  [30, 80],
  [40, 100],
];

interface MaintenanceStreaks {
  daysMaintained: number | null;
  outOfRangeWeeks: number;
}

@Component({
  selector: 'app-dashboard',
  templateUrl: 'dashboard.page.html',
  styleUrls: ['dashboard.page.scss'],
  imports: [CommonModule, IonContent, IonIcon, IonCard, IonCardContent, IonBadge, IonButton, AppHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPage {
  private readonly databaseService = inject(DatabaseService);
  private readonly modalCtrl = inject(ModalController);
  private readonly logger = inject(LogService);
  private readonly telemetry = inject(TelemetryService);

  private readonly rawTrend = computed(() => this.databaseService.latestEntry()?.trend ?? null);
  private readonly userSettings = this.databaseService.extendedSettings;
  private readonly entriesAfterGoalStart = this.databaseService.entriesAfterGoalStart;
  private readonly weightUnit = this.databaseService.weightUnit;
  private readonly activeGoal = this.databaseService.activeGoal;
  private readonly activeGoalRatePct = this.databaseService.activeGoalRatePct;
  private readonly goalWeightValue = computed(() => this.activeGoal()?.goalWeight ?? null);
  private readonly maintenanceRange = computed(() => this.userSettings()?.coaching.maintRange ?? null);
  private readonly lookbackDays = computed(() => rateLookbackDays(this.goalType()));
  private readonly estimatedRate = computed(() => {
    const trend = this.rawTrend();
    if (!trend) return null;
    return this.rateEstimate(this.entriesAfterGoalStart(), this.lookbackDays(), this.weightUnit());
  });
  private readonly assessedRate = computed(() =>
    assessRate(this.estimatedRate(), this.rawTrend(), {
      fixedThresholdPct: this.goalType() === 'Weight Loss' || this.goalType() === 'Lean Gain' ? RATE_GOAL_FLAT_PCT : null,
      resolvePct: this.activeGoalRatePct(),
    }),
  );
  private readonly displayRate = computed(() => this.estimatedRate()?.rate ?? null);
  private readonly maintenanceOffsetValue = computed(() => {
    const trend = this.rawTrend();
    const goalWeight = this.goalWeightValue();
    if (this.goalType() !== 'Maintenance' || !trend || goalWeight === null) return null;
    return trend - goalWeight;
  });
  private readonly maintenanceStreaks = computed<MaintenanceStreaks>(() => {
    if (this.goalType() !== 'Maintenance') return { daysMaintained: null, outOfRangeWeeks: 0 };
    return this.calculateMaintenanceStreaks(this.entriesAfterGoalStart(), this.activeGoal(), this.maintenanceRange());
  });
  private readonly scheduleProjectionState = computed(() => {
    if (this.goalType() === 'Maintenance') return null;
    return this.calculateScheduleProjection(this.rawTrend(), this.activeGoal(), this.userSettings());
  });
  private readonly scheduleOffsetValue = computed(() => {
    const trend = this.rawTrend();
    const projection = this.scheduleProjectionState();
    return trend !== null && projection ? trend - projection.projectedWeight : null;
  });
  private readonly scheduleDaysAheadValue = computed(() => {
    const trend = this.rawTrend();
    const goal = this.activeGoal();
    return this.scheduleProjectionState() && trend !== null && goal ? this.calculateScheduleDaysAhead(goal, trend) : null;
  });
  private readonly stallWeeksValue = computed(() =>
    this.goalType() === 'Maintenance' ? 0 : this.calculateStallWeeks(this.entriesAfterGoalStart(), this.activeGoal(), this.userSettings()),
  );

  readonly trendDisplay = computed<WeightPart[] | null>(() => {
    const trend = this.rawTrend();
    return trend ? formatWeight(trend, this.weightUnit()).parts : null;
  });
  readonly goalWeight = computed(() => {
    const weight = this.goalWeightValue();
    return weight !== null ? formatWeight(weight, this.weightUnit()).text : null;
  });
  readonly startWeight = computed(() => this.activeGoal()?.startWeight ?? null);
  readonly goalType = computed<GoalType | null>(() => this.activeGoal()?.type ?? null);
  readonly maintRange = computed(() => {
    const range = this.maintenanceRange();
    return range !== null ? formatWeight(range, this.weightUnit()).text : null;
  });
  readonly maintOffset = computed(() => {
    const offset = this.maintenanceOffsetValue();
    return offset !== null ? formatWeight(offset, this.weightUnit()).text : null;
  });
  readonly maintPercent = computed(() => {
    const offset = this.maintenanceOffsetValue();
    const range = this.maintenanceRange();
    if (offset === null || range === null) return null;
    return Math.max(0, Math.min(100, ((offset + range) / (2 * range)) * 100));
  });
  readonly scheduleStatusLabel = computed(() => this.calculateScheduleStatusLabel(this.scheduleDaysAheadValue()));
  readonly schedulePercent = computed(() => {
    const projection = this.scheduleProjectionState();
    const offset = this.scheduleOffsetValue();
    if (!projection || offset === null || projection.range <= 0) return null;
    const normalizedOffset = this.goalType() === 'Weight Loss' ? -offset : offset;
    return Math.max(0, Math.min(100, ((normalizedOffset + projection.range) / (2 * projection.range)) * 100));
  });
  readonly bwPercentPerWeek = computed(() => this.calculateBwPercentPerWeek(this.rawTrend(), this.displayRate()));
  readonly energyBalance = computed(() => this.calculateEnergyBalance(this.displayRate(), this.weightUnit()));
  readonly remaining = computed(() =>
    this.goalType() === 'Maintenance'
      ? null
      : this.calculateRemaining(this.rawTrend(), this.goalWeightValue(), this.goalType(), this.weightUnit()),
  );
  readonly progressPercent = computed(() =>
    this.goalType() === 'Maintenance' ? null : this.calculateProgressPercent(this.activeGoal(), this.rawTrend()),
  );
  readonly expectedGoalDate = computed(() =>
    this.goalType() === 'Maintenance'
      ? null
      : this.calculateExpectedGoalDate(this.rawTrend(), this.goalWeightValue(), this.displayRate(), this.goalReached()),
  );
  readonly daysMaintained = computed(() => this.maintenanceStreaks().daysMaintained);
  readonly stability = computed<{ ratio: number; level: StabilityLevel } | null>(() =>
    this.goalType() === 'Maintenance'
      ? this.calculateStability(this.entriesAfterGoalStart(), this.userSettings()?.coaching.noiseFloor ?? 0)
      : null,
  );
  readonly goalReached = computed(() =>
    this.goalType() === 'Maintenance' ? false : this.calculateGoalReached(this.rawTrend(), this.weightUnit(), this.activeGoal()),
  );
  readonly dataQuality = computed<DataQualityVm | null>(() => {
    if (!this.activeGoal()) return null;
    return this.calculateDataQuality(this.entriesAfterGoalStart(), this.estimatedRate(), this.assessedRate(), this.lookbackDays());
  });
  readonly recommendation = computed(() =>
    this.calculateRecommendation(
      this.rawTrend(),
      this.assessedRate(),
      this.activeGoal(),
      this.entriesAfterGoalStart(),
      this.stability()?.level ?? null,
      this.userSettings(),
      this.scheduleProjectionState(),
      this.goalReached(),
      this.stallWeeksValue(),
      this.maintenanceStreaks().outOfRangeWeeks,
    ),
  );
  readonly rateLabel = computed(() => this.calculateRateLabel(this.estimatedRate(), this.assessedRate(), this.weightUnit()));
  readonly bmi = computed(() => this.calculateBmiView(this.rawTrend(), this.weightUnit(), this.userSettings()?.heightCm ?? null));

  constructor() {
    addIcons({
      addOutline,
      calendarOutline,
      flagOutline,
      flameOutline,
      informationCircleOutline,
      pulseOutline,
      scaleOutline,
      shieldCheckmarkOutline,
      bulbOutline,
      swapVerticalOutline,
      trendingDownOutline,
    });

    effect(() => {
      const s = this.stability();
      const settings = this.databaseService.extendedSettings();
      if (!s || !settings) return;
      this.telemetry.stabilityRatio(s.ratio, s.level, unitToKg(settings.coaching.noiseFloor, settings.weightUnit));
    });
  }

  async openLogWeight(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: LogWeightModalComponent,
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });

    await modal.present();
  }

  async openSetGoal(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SetGoalModalComponent,
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });
    await modal.present();
  }

  async openBmiInfo(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: ProfileInfoModalComponent,
      componentProps: { topic: 'bmi' },
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });
    await modal.present();
  }

  private calculateBmiView(trend: number | null, weightUnit: WeightUnit, heightCm: number | null): BmiVm | null {
    if (!trend || !heightCm || heightCm <= 0) return null;
    const heightM = heightCm / 100;
    const trendKg = unitToKg(trend, weightUnit);
    const bmi = trendKg / (heightM * heightM);
    const category = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy' : bmi < 30 ? 'Overweight' : 'Obese';
    const tone = bmi < 18.5 ? 'under' : bmi < 25 ? 'healthy' : bmi < 30 ? 'over' : 'obese';
    return {
      value: bmi.toFixed(1),
      category,
      tone,
      markerPercent: this.bmiGaugePercent(bmi),
    };
  }

  private bmiGaugePercent(bmi: number): number {
    if (bmi <= BMI_GAUGE_STOPS[0][0]) return 0;
    for (let i = 1; i < BMI_GAUGE_STOPS.length; i++) {
      const [x1, y1] = BMI_GAUGE_STOPS[i];
      if (bmi <= x1) {
        const [x0, y0] = BMI_GAUGE_STOPS[i - 1];
        return y0 + ((bmi - x0) / (x1 - x0)) * (y1 - y0);
      }
    }
    return 100;
  }

  private isWithinPercentage(value: number, reference: number, percentage: number): boolean {
    if (reference === 0) return value === 0;
    return Math.abs(value / reference) * 100 < percentage;
  }

  private calculateBwPercentPerWeek(trendWeight: number | null, weeklyRate: number | null): string | null {
    if (trendWeight == null || weeklyRate == null || trendWeight === 0) return null;
    const pct = (weeklyRate / trendWeight) * 100;
    const sign = pct > 0 ? '+' : '';
    return `${sign}${pct.toFixed(2)}%`;
  }

  /** Weekly rate (in user's unit) → approximate kcal/day. */
  private calculateEnergyBalance(weeklyRate: number | null, unit: WeightUnit): string | null {
    if (weeklyRate == null) return null;
    const kcalPerUnit = ENERGY_PER_KG_KCAL / kgToUnit(1, unit);
    const kcal = Math.round((weeklyRate * kcalPerUnit) / 7 / 10) * 10;
    if (kcal === 0) return '≈ 0 kcal/day';
    return `${kcal > 0 ? '+' : '−'}${Math.abs(kcal)} kcal/day`;
  }

  /** 0–100 progress from goal start to goal weight, based on trend. */
  private calculateProgressPercent(goal: Goal | null, trend: number | null): number | null {
    const ratio = this.goalProgressRatio(goal, trend);
    if (ratio === null) return null;
    return Math.round(Math.max(0, Math.min(100, ratio * 100)));
  }

  /** Unclamped fraction of the way from goal start to goal weight (1 = reached, may exceed 1 on overshoot). */
  private goalProgressRatio(goal: Goal | null, trend: number | null): number | null {
    if (!goal || trend == null || goal.type === 'Maintenance') return null;
    const total = goal.goalWeight - goal.startWeight;
    if (this.isWithinPercentage(total, goal.startWeight, 0.01)) return null;
    return (trend - goal.startWeight) / total;
  }

  /** Days ahead (+) or behind (−) the linear plan, based on trend weight. */
  private calculateScheduleDaysAhead(goal: Goal, trend: number): number | null {
    const ratio = this.goalProgressRatio(goal, trend);
    if (ratio === null) return null;
    const totalDays = (goal.goalDateMs - goal.startDateMs) / 86400000;
    const elapsedDays = (todayLocalMidnightMs() - goal.startDateMs) / 86400000;
    return Math.round(ratio * totalDays - elapsedDays);
  }

  private calculateScheduleStatusLabel(days: number | null): string | null {
    if (days === null) return null;
    if (days === 0) return 'On track';
    const n = Math.abs(days);
    return `${n} ${n === 1 ? 'day' : 'days'} ${days > 0 ? 'ahead' : 'behind'}`;
  }

  private calculateRemaining(
    trendWeight: number | null,
    goalWeight: number | null,
    goalType: GoalType | null,
    unitLabel: WeightUnit,
  ): string | null {
    if (trendWeight == null || goalWeight == null || goalType == null) return null;
    const diff = goalType === 'Weight Loss' ? Math.max(0, trendWeight - goalWeight) : Math.max(0, goalWeight - trendWeight);
    return formatWeight(this.isWithinPercentage(diff, goalWeight, 0.01) ? 0 : diff, unitLabel).text;
  }

  private hasMinRecentEntriesForMetrics(entriesAfterGoalStart: WeightEntry[]): boolean {
    if (!entriesAfterGoalStart.length) return false;
    const cutoffMs = todayLocalMidnightMs() - RATE_OUTDATED_AFTER_DAYS * 86400000;
    // Entries are sorted ascending, so the newest one tells us whether any falls inside the window.
    return entriesAfterGoalStart[entriesAfterGoalStart.length - 1].dateMs >= cutoffMs;
  }

  private rateEstimate(entries: WeightEntry[], lookbackDays: number, unit: WeightUnit): RateEstimate | null {
    if (entries.length < 2 || !this.hasMinRecentEntriesForMetrics(entries)) return null;
    const latestMs = entries[entries.length - 1].dateMs;
    const cutoff = latestMs - lookbackDays * 86400000;
    const samples = entries.filter(e => e.dateMs >= cutoff);
    return estimateWeeklyRate(samples, kgToUnit(RATE_NOISE_FLOOR_KG, unit));
  }

  private calculateMaintenanceStreaks(
    entriesAfterGoalStart: WeightEntry[],
    goal: Goal | null,
    maintRange: number | null,
  ): MaintenanceStreaks {
    const streaks: MaintenanceStreaks = { daysMaintained: null, outOfRangeWeeks: 0 };
    if (!entriesAfterGoalStart.length || goal == null || maintRange == null) return streaks;

    // Walk backward over the run of points on the same side of the range as the latest point
    const last = entriesAfterGoalStart.length - 1;
    const latestInRange = Math.abs(entriesAfterGoalStart[last].trend - goal.goalWeight) <= maintRange;
    let streakStart = last;
    for (let i = last; i >= 0; i--) {
      if (Math.abs(entriesAfterGoalStart[i].trend - goal.goalWeight) <= maintRange !== latestInRange) break;
      streakStart = i;
    }
    const streakDays = Math.max(0, Math.round((todayLocalMidnightMs() - entriesAfterGoalStart[streakStart].dateMs) / 86400000));

    streaks.daysMaintained = latestInRange ? streakDays : 0;

    if (
      !latestInRange &&
      entriesAfterGoalStart.length >= 2 &&
      this.hasMinRecentEntriesForMetrics(entriesAfterGoalStart) &&
      goal.type === 'Maintenance' &&
      maintRange > 0
    ) {
      this.logger.debug('Maintenance out-of-range days calculated:', streakDays);
      streaks.outOfRangeWeeks = Math.floor(streakDays / 7);
    }
    return streaks;
  }

  private calculateExpectedGoalDate(
    trendWeight: number | null,
    goalWeight: number | null,
    weeklyRate: number | null,
    goalReached: boolean,
  ): string | null {
    if (trendWeight == null || goalWeight == null || weeklyRate == null) return null;
    const remaining = goalWeight - trendWeight;
    if (goalReached) return 'Reached';
    if (this.isWithinPercentage(weeklyRate, trendWeight, 0.005)) return 'Stalled';
    if (Math.sign(remaining) !== Math.sign(weeklyRate)) return 'Off track';

    const weeks = Math.abs(remaining / weeklyRate);
    const days = Math.ceil(weeks * 7);
    const goalDate = todayLocalMidnightDate();
    goalDate.setDate(goalDate.getDate() + days);

    const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
    if (goalDate.getFullYear() !== todayLocalMidnightDate().getFullYear()) {
      opts.year = '2-digit';
    }
    return goalDate.toLocaleDateString(undefined, opts);
  }

  private calculateStability(entriesAfterGoalStart: WeightEntry[], noiseFloor: number): { ratio: number; level: StabilityLevel } | null {
    if (entriesAfterGoalStart.length < 2 || !this.hasMinRecentEntriesForMetrics(entriesAfterGoalStart) || noiseFloor <= 0) return null;
    const latestMs = entriesAfterGoalStart[entriesAfterGoalStart.length - 1].dateMs;
    const cutoffMs = latestMs - STABILITY_WINDOW_DAYS * 86400000;
    let recent = entriesAfterGoalStart.filter(e => e.dateMs >= cutoffMs);
    if (recent.length < STABILITY_MIN_SAMPLES) {
      recent = entriesAfterGoalStart.slice(-STABILITY_MIN_SAMPLES);
    }
    if (recent.length < STABILITY_MIN_SAMPLES) return null;

    // SD around the window's own straight line, so real drift (reported by the rate logic) isn't counted as instability.
    const n = recent.length;
    const xs = recent.map(e => (e.dateMs - latestMs) / 86400000);
    const ys = recent.map(e => e.weight);
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    const slope = sxx > 0 ? xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx : 0;
    const sse = xs.reduce((s, x, i) => s + (ys[i] - (my + slope * (x - mx))) ** 2, 0);
    const ratio = Math.sqrt(sse / (n - 2)) / noiseFloor;

    if (ratio <= STABILITY_RATIO_VERY_STABLE) return { ratio, level: StabilityLevel.VERY_STABLE };
    if (ratio <= STABILITY_RATIO_STABLE) return { ratio, level: StabilityLevel.STABLE };
    if (ratio <= STABILITY_RATIO_MODERATE) return { ratio, level: StabilityLevel.MODERATE };
    return { ratio, level: StabilityLevel.FLUCTUATING };
  }

  // Covers all data, but driven by rate quality, the most important part of data quality.
  private calculateDataQuality(
    entriesAfterGoalStart: WeightEntry[],
    est: RateEstimate | null,
    rate: RateAssessment | null,
    lookback: number,
  ): DataQualityVm | null {
    if (!est || !rate) return null;
    const staleDays = (todayLocalMidnightMs() - entriesAfterGoalStart[entriesAfterGoalStart.length - 1].dateMs) / 86400000;
    const hasLargeGap = est.maxGapDays > lookback * RATE_MAX_GAP_FRACTION;
    if (rate.confidence === 'low' || staleDays > RATE_STALE_AFTER_DAYS || hasLargeGap) {
      return { label: 'Rough estimates', level: 'rough' };
    }
    return rate.confidence === 'high' ? { label: 'High precision', level: 'high' } : null;
  }

  private calculateRateLabel(est: RateEstimate | null, rate: RateAssessment | null, unit: WeightUnit): string {
    if (!est || !rate) return 'Need more data';
    const sign = est.rate > 0 ? '+' : '';
    return `${sign}${formatWeight(est.rate, unit, 1).text}/week`;
  }

  private calculateGoalReached(rawTrend: number | null, weightUnit: WeightUnit, activeGoal: Goal | null): boolean {
    if (!activeGoal || !rawTrend) return false;
    const trendValue = roundWeightNum(rawTrend, weightUnit);
    const ratio = this.goalProgressRatio(activeGoal, trendValue);
    if (ratio !== null) return ratio >= 1;
    // Fallback for zero-span goals, where the ratio is undefined.
    const { goalWeight, type: goalType } = activeGoal;
    return (
      goalWeight != null &&
      ((goalType === 'Weight Loss' && trendValue <= goalWeight) || (goalType === 'Lean Gain' && trendValue >= goalWeight))
    );
  }

  private calculateScheduleProjection(
    trendWeight: number | null,
    activeGoal: Goal | null,
    userSettings: UserSettingsExtended | null,
  ): { projectedWeight: number; range: number } | null {
    if (!trendWeight || !activeGoal || activeGoal.type === 'Maintenance' || !userSettings?.coaching) {
      return null;
    }
    this.logger.debug('Calculating schedule projection for trendWeight:', trendWeight, 'activeGoal:', activeGoal);
    const today = todayLocalMidnightMs();
    const totalDuration = activeGoal.goalDateMs - activeGoal.startDateMs;
    const elapsed = today - activeGoal.startDateMs;
    if (totalDuration <= 0 || elapsed <= 0 || elapsed >= totalDuration) return null;

    const delta = activeGoal.goalWeight - activeGoal.startWeight;
    const projectedWeight = activeGoal.startWeight + delta * (elapsed / totalDuration);
    const totalDays = totalDuration / 86400000;
    const {
      scheduleToleranceWeeks = 2.0,
      rangeCap = kgToUnit(2.0, userSettings.weightUnit),
      noiseFloor = kgToUnit(0.5, userSettings.weightUnit),
    } = userSettings?.coaching ?? {};
    const range = Math.min(Math.max(Math.abs(delta / totalDays) * scheduleToleranceWeeks * 7, noiseFloor), rangeCap);

    this.logger.debug('Schedule projection:', { projectedWeight, range });
    return { projectedWeight, range };
  }

  /**
   * Count consecutive weeks (looking backward from today) where the trend
   * has not moved meaningfully toward the goal. A week is "stalled" when
   * the absolute trend change over that 7-day window is <= noiseFloorPct.
   */
  private calculateStallWeeks(
    entriesAfterGoalStart: WeightEntry[],
    activeGoal: Goal | null,
    userSettings: UserSettingsExtended | null,
  ): number {
    if (
      !activeGoal ||
      entriesAfterGoalStart.length < 2 ||
      !this.hasMinRecentEntriesForMetrics(entriesAfterGoalStart) ||
      !userSettings ||
      activeGoal.type === 'Maintenance'
    )
      return 0;

    const today = todayLocalMidnightMs();
    const fourWeeksMaxEntries = entriesAfterGoalStart.filter(e => e.dateMs > today - 4 * 7 * 86400000);

    const noiseFloorPct =
      activeGoal.type === 'Lean Gain' ? userSettings.coaching.idealGainFloorPct : userSettings.coaching.idealLossFloorPct;
    const msPerWeek = 7 * 86400000;
    let weeks = 0;

    // Walk backward week by week starting from today
    for (let weekEnd = today; ; weekEnd -= msPerWeek) {
      const weekStart = weekEnd - msPerWeek;

      // Find the entry closest to weekEnd and weekStart
      const endEntry = this.closestEntry(fourWeeksMaxEntries, weekEnd);
      const startEntry = this.closestEntry(fourWeeksMaxEntries, weekStart);

      // Stop if we can't find entries spanning at least half a week
      if (!endEntry || !startEntry || endEntry === startEntry) break;
      if (Math.abs(endEntry.dateMs - startEntry.dateMs) < 3 * 86400000) break;

      const trendDelta = Math.abs(endEntry.trend - startEntry.trend);
      const thresholdAbs = (endEntry.trend * noiseFloorPct) / 100;
      this.logger.debug('Stall week check - trendDelta:', trendDelta, 'thresholdAbs:', thresholdAbs);
      if (trendDelta > thresholdAbs) break; // meaningful movement → not stalled

      weeks++;
      if (weekStart <= activeGoal.startDateMs) break; // don't look before goal start
    }

    this.logger.debug('Stall weeks calculated:', weeks);
    return weeks;
  }

  private closestEntry(entries: WeightEntry[], targetMs: number): WeightEntry | null {
    if (!entries.length) return null;
    return entries.reduce((best, e) => (Math.abs(e.dateMs - targetMs) < Math.abs(best.dateMs - targetMs) ? e : best));
  }

  private calculateRecommendation(
    trendWeight: number | null,
    rate: RateAssessment | null,
    activeGoal: Goal | null,
    entriesAfterGoalStart: WeightEntry[],
    stabilityLevel: StabilityLevel | null,
    userSettings: UserSettingsExtended | null,
    idealCurrentWeight: { projectedWeight: number; range: number } | null,
    goalReached: boolean,
    stallWeeks: number,
    maintenanceOutOfRangeWeeks: number,
  ): string {
    if (!activeGoal) {
      return 'Set a new goal to view statistics and receive personalized recommendations.';
    }

    const atGoalStart = activeGoal.startDateMs > todayLocalMidnightMs() - RATE_OUTDATED_AFTER_DAYS * 86400000;

    if (!this.hasMinRecentEntriesForMetrics(entriesAfterGoalStart)) {
      if (!atGoalStart) {
        return 'Your logs are outdated. Resume logging to get reliable recommendations.';
      }
      return `You're at the start of a new goal. Log at least ${RATE_MIN_ENTRIES} times to view statistics and recommendations.`;
    }
    if (!rate) {
      const remainingLogs = RATE_MIN_ENTRIES - entriesAfterGoalStart.length;
      const timeWord = remainingLogs === 1 ? 'time' : 'times';
      return `We can't calculate your weekly rate yet. Log at least ${remainingLogs} more ${timeWord} to view statistics and recommendations.`;
    }
    if (trendWeight == null || userSettings == null) {
      return 'Start logging to unlock custom recommendations.';
    }

    const goalWeight = activeGoal.goalWeight;
    const goalType = activeGoal.type;
    const weightUnit = userSettings.weightUnit;

    // prettier-ignore
    const { maxLossRate, idealLossFloorPct, steadyLossFloorPct, idealGainFloorPct, idealGainCeilingPct, deficitStep, surplusStep, minorDeficitStep, minorSurplusStep, maintMinorStep, maintMajorCut, maintMajorAdd, customAdvice, maintRange } = userSettings.coaching;

    if (goalReached) {
      return 'You have reached your goal weight! Consider setting a maintenance or new target.';
    }

    // Loss/gain advice is built on the rate, so don't give any when the rate can't be told apart from noise.
    // Maintenance still works: range breaches use the trend offset, not the slope.
    if (goalType !== 'Maintenance' && rate.inconclusive) {
      const isWord = atGoalStart ? 'is still' : 'is';
      return `Your weekly rate ${isWord} too uncertain to act on. Log most days for a week or two and the trend will sharpen.`;
    }

    const beyondNoise = Math.abs(rate.pctPerWeek) >= rate.sePct;
    const isGaining = rate.state === 'rising' && (goalType !== 'Weight Loss' || beyondNoise);
    const isLosing = rate.state === 'falling' && (goalType !== 'Lean Gain' || beyondNoise);
    // Only a rising/falling slope gets a magnitude; flat/inconclusive map to 0 so band checks can't fire.
    const bwPct = isGaining || isLosing ? Math.abs(rate.pctPerWeek) : 0;

    // ── Calorie ↔ steps helpers ──
    // Steps are offered as half of the calorie step ("split it"), because asking for the full
    // amount in steps (often 5,000+) is unrealistic. Everything scales with body weight.
    const half = (kcal: number): number => Math.round(kcal / 2);
    const walkSplit = (kcal: number): string =>
      `or split it: ~${half(kcal)} kcal less plus ~${kcalToSteps(kcal / 2, trendWeight, weightUnit).toLocaleString('en-US')} more daily steps`;

    // "Catch-up" surplus for the gain phase: a bit more than the normal step, never above the gain ceiling.
    const gainCeilingKcal = weeklyPctToDailyKcal(idealGainCeilingPct, trendWeight, weightUnit);
    const catchUpSurplus = Math.max(surplusStep, Math.round(Math.min(surplusStep * 1.5, gainCeilingKcal) / 5) * 5);

    let scheduleStatus: 'ahead' | 'behind' | 'on-track' | null = null;
    let offTrack = false;
    let scheduleLabel = '';
    if (idealCurrentWeight) {
      const deviation = Math.abs(trendWeight - idealCurrentWeight.projectedWeight);
      const warnRange = idealCurrentWeight.range / 1.5; // Use 2/3 of the range as the threshold for being "on-track"
      if (idealCurrentWeight.range > 0 && deviation > warnRange) {
        offTrack = deviation > idealCurrentWeight.range;
        if (goalType === 'Weight Loss') {
          if (trendWeight < idealCurrentWeight.projectedWeight) {
            scheduleStatus = 'ahead';
            scheduleLabel = offTrack ? 'ahead of' : 'drifting ahead of';
          } else {
            scheduleStatus = 'behind';
            scheduleLabel = offTrack ? 'behind' : 'falling behind';
          }
        } else {
          if (trendWeight > idealCurrentWeight.projectedWeight) {
            scheduleStatus = 'ahead';
            scheduleLabel = offTrack ? 'ahead of' : 'drifting ahead of';
          } else {
            scheduleStatus = 'behind';
            scheduleLabel = offTrack ? 'behind' : 'falling behind';
          }
        }
      } else {
        scheduleStatus = 'on-track';
      }
    }

    switch (goalType) {
      case 'Weight Loss': {
        const nearLossGoal = goalWeight != null && this.isWithinPercentage(trendWeight - goalWeight, goalWeight, 0.01);

        // 1. Moving Backwards
        if (isGaining) {
          if (scheduleStatus === 'behind') {
            return (
              `Weight is trending up and you're ${scheduleLabel} schedule. Re-evaluate intake urgently — track every meal for a few days.` +
              customAdvice
            );
          }
          return (
            'Weight is trending up while in a loss phase. Re-evaluate intake — track a few days to find hidden calories.' + customAdvice
          );
        }

        // 2. Too Fast
        if (bwPct > maxLossRate) {
          if (nearLossGoal) {
            return `You are practically at your goal! Since you're moving very fast, you can start adding back a few calories now to ease smoothly into maintenance.`;
          }
          if (scheduleStatus === 'ahead') {
            return `Loss rate exceeds ${maxLossRate}% of body weight per week and you're ${scheduleLabel} schedule. Ease off slightly — you can afford to slow down and preserve lean mass.`;
          }
          return (
            `Loss rate exceeds ${maxLossRate}% of body weight per week. Slow down slightly to preserve lean mass and training performance.` +
            customAdvice
          );
        }

        // 3. Ideal Range
        if (bwPct >= idealLossFloorPct) {
          if (nearLossGoal) {
            return 'Almost at your goal and losing at a perfect pace! Finish strong — no changes needed.';
          }
          if (scheduleStatus === 'behind') {
            return `Loss rate is in an ideal range. You're ${scheduleLabel} schedule, but cutting more calories now risks muscle loss and fatigue. Stay the course.`;
          }
          return 'Rate is in an ideal range for fat loss. Maintain current calories and activity.';
        }

        // 4. Steady / Slightly Slow
        if (bwPct >= steadyLossFloorPct) {
          if (nearLossGoal) {
            return `You're incredibly close to your goal! Just a tiny final push — trim ~${minorDeficitStep} kcal or add a short walk — will get you across the finish line.`;
          }
          if (scheduleStatus === 'behind') {
            if (stallWeeks >= 3) {
              return 'Progress has been slow for a while. If diet fatigue is setting in, consider switching to a Maintenance goal for a planned break — then restart with fresh momentum.';
            }
            if (stallWeeks >= 2) {
              return 'Progress has been sluggish for two weeks now. Common culprits: larger weekend portions, liquid calories you forgot about, or less movement than usual. Try swapping one snack or cutting a sugary drink.';
            }
            return (
              `Losing steadily but ${scheduleLabel} schedule. Consider increasing your deficit by ~${deficitStep} kcal to catch up.` +
              customAdvice
            );
          }
          return `Losing steadily. If progress stalls, a small nudge can help — trim ~${minorDeficitStep} kcal, ${walkSplit(minorDeficitStep)}.`;
        }

        // 5. Very Slow
        if (isLosing) {
          if (nearLossGoal) {
            return `You're incredibly close to your goal! Progress has slowed, but a tiny final push — trim ~${minorDeficitStep} kcal or add a short walk — will close the gap.`;
          }
          if (stallWeeks >= 3) {
            return 'Progress has been minimal for several weeks. If motivation is fading, consider a short Maintenance phase to reset — a structured break beats burnout.';
          }
          if (stallWeeks >= 2) {
            return 'Still losing, but barely. This pattern has persisted for two weeks — look for easy wins: cut a liquid calorie, reduce cooking oil by a tablespoon, or add a 15-min daily walk.';
          }
          if (scheduleStatus === 'behind') {
            return (
              `Progress is slow and you're ${scheduleLabel} schedule. Try reducing intake by ~${deficitStep} kcal, ${walkSplit(deficitStep)}, to get back on track.` +
              customAdvice
            );
          }
          return (
            `Progress is slower than optimal. Try reducing intake by ~${minorDeficitStep} kcal, ${walkSplit(minorDeficitStep)}.` +
            customAdvice
          );
        }

        // 6. Flat / Stalled
        if (nearLossGoal) {
          return `You're incredibly close to your goal! Progress has paused, but a tiny final push — cut ~${minorDeficitStep} kcal or take a short walk — will get you across the finish line.`;
        }
        if (stallWeeks >= 3) {
          return 'Weight has been flat for 3+ weeks. Repeating the same approach is unlikely to break through. Consider a Maintenance phase to recover, then restart your deficit with a fresh plan.';
        }
        if (stallWeeks >= 2) {
          return "Weight hasn't budged in two weeks. Look for sneaky extras — cooking oils, sauces, weekend portions, or that extra handful of snacks. Cutting one of these is often enough to restart progress.";
        }
        if (scheduleStatus === 'behind') {
          return (
            `Weight is flat and you're ${scheduleLabel} schedule. Create a deficit now — cut ~${deficitStep} kcal, ${walkSplit(deficitStep)} — to get things moving.` +
            customAdvice
          );
        }
        return (
          `Weight is flat. Create a modest deficit — cut ~${minorDeficitStep} kcal, ${walkSplit(minorDeficitStep)} — to get things moving.` +
          customAdvice
        );
      }

      case 'Lean Gain': {
        const nearGainGoal = goalWeight != null && goalWeight > 0 && (goalWeight - trendWeight) / goalWeight < 0.005;

        // 1. Moving Backwards
        if (isLosing) {
          if (scheduleStatus === 'behind') {
            return (
              `Weight is dropping and you're ${scheduleLabel} schedule. Increase calories — add ~${catchUpSurplus} kcal (e.g., a snack or a dense shake) daily.` +
              customAdvice
            );
          }
          return 'Weight is dropping during a gain phase. Increase calories — add a snack or larger portion to one meal.' + customAdvice;
        }

        // 2. Above Ceiling (Gaining Too Fast)
        if (bwPct > idealGainCeilingPct) {
          if (nearGainGoal) {
            return `You are practically at your goal! Since your gain rate is above your target ceiling (${idealGainCeilingPct}% of body weight per week), start trimming your surplus now to ease into maintenance.`;
          }
          if (scheduleStatus === 'ahead') {
            return `Gaining faster than your target ceiling (${idealGainCeilingPct}% of body weight per week) and ${scheduleLabel} schedule. Pull back surplus by ~${surplusStep} kcal — no need to add excess fat.`;
          }
          return (
            `Gain rate of ${bwPct.toFixed(2)}% of body weight per week exceeds your optimal ceiling (${idealGainCeilingPct}%). Excess weight is likely fat accumulation — pull back surplus by ~${minorSurplusStep} kcal.` +
            customAdvice
          );
        }

        // 3. Optimal Lean-Gain Band
        if (bwPct >= idealGainFloorPct) {
          if (nearGainGoal) {
            return 'Almost at your goal with an optimal lean-gain pace! Keep going, no changes needed.';
          }
          if (scheduleStatus === 'behind') {
            return `Lean-gain pace is biologically optimal. You're ${scheduleLabel} your calendar target, but adding calories now risks unnecessary fat gain. Stay the course.`;
          }
          return 'Lean-gain pace is on track. Keep training hard and calories consistent.';
        }

        // 4. Slow
        if (isGaining) {
          if (nearGainGoal) {
            return `Nearly at your goal but progress has slowed. A small nudge — add ~${minorSurplusStep} kcal or a calorie-dense snack — should close the gap.`;
          }
          if (scheduleStatus === 'behind') {
            if (stallWeeks >= 3) {
              return 'Gains have been minimal for several weeks. If appetite is the bottleneck, try calorie-dense liquids (shakes, smoothies) or eating more frequently rather than bigger meals.';
            }
            if (stallWeeks >= 2) {
              return 'Gaining very slowly for two weeks running. Make sure you are not skipping meals on busy days — try adding a snack or a calorie-dense shake to fill the gap without forcing bigger meals.';
            }
            return (
              `Gaining slowly and ${scheduleLabel} schedule. Add ~${surplusStep} kcal from protein or carbs to get back on track.` +
              customAdvice
            );
          }
          return (
            `Gaining slowly. If strength is not progressing, try adding ~${minorSurplusStep} kcal from protein or carbs.` + customAdvice
          );
        }

        // 5. Flat / Stalled
        if (nearGainGoal) {
          return `Nearly at your goal but progress has stalled. A small nudge — add ~${minorSurplusStep} kcal or a calorie-dense snack — should close the gap.`;
        }
        if (stallWeeks >= 3) {
          return 'Weight has been flat for 3+ weeks during a gain phase. If eating more feels unsustainable, consider switching to a Maintenance goal — holding your current weight is still progress.';
        }
        if (stallWeeks >= 2) {
          return "Scale hasn't moved in two weeks. Try adding an easy calorie source you won't skip — a handful of nuts, a glass of whole milk, or a peanut butter toast.";
        }
        if (scheduleStatus === 'behind') {
          return (
            `Weight is flat and you're ${scheduleLabel} schedule. Increase intake by ~${catchUpSurplus} kcal — calorie-dense foods help.` +
            customAdvice
          );
        }
        return `Weight is flat. Increase intake — an extra ~${minorSurplusStep} kcal should move the scale.` + customAdvice;
      }

      // prettier-ignore
      case 'Maintenance': {
        if (goalWeight == null || maintRange == null || maintRange <= 0) {
          return 'No target weight set for maintenance. Keep logging to maintain current trends or set a clear goal.';
        }

        const offset = trendWeight - goalWeight;
        const absOffset = Math.abs(offset);
        
        // Use 2/3 of the allowed range as the "early warning" threshold
        const warnThreshold = maintRange * (2 / 3);
        const isAbove = offset > warnThreshold;
        const isBelow = offset < -warnThreshold;
        const onTarget = !isAbove && !isBelow;

        // True Out-of-Range breach
        const isOutOfRange = absOffset > maintRange;

        const movingAway = (isAbove && isGaining) || (isBelow && isLosing);
        const movingToward = (isAbove && isLosing) || (isBelow && isGaining);
        const drifting = isGaining || isLosing;

        const noData = stabilityLevel == null;
        const stable = !noData && (stabilityLevel === StabilityLevel.STABLE || stabilityLevel === StabilityLevel.VERY_STABLE);
        const moderate = !noData && stabilityLevel === StabilityLevel.MODERATE;
        const fluctuating = !noData && stabilityLevel === StabilityLevel.FLUCTUATING;
        
        // --- 1. BOUNDARY BREACH (Out of Range) ---
        // Address absolute deviations first, regardless of speed
        if (isOutOfRange) {
          // --- Persistent drift escalation (maintenance) ---
          if (!movingToward && maintenanceOutOfRangeWeeks >= 3) {
            return isAbove
              ? 'Weight has sat above your target for 3+ weeks. Your maintenance calories may have shifted — consider recalculating your baseline or adjusting your target weight to match your current lifestyle.'
              : 'Weight has sat below your target for 3+ weeks. Your maintenance calories may have shifted — consider recalculating your baseline or adjusting your target weight to match your current lifestyle.';
          }
          if (!movingToward && maintenanceOutOfRangeWeeks >= 2) {
            return isAbove
              ? 'Weight has been stuck above target for two weeks. Before making calorie cuts, check for consistency gaps — weekend eating, alcohol, or stress-related snacking may be the culprit.'
              : 'Weight has been stuck below target for two weeks. Check whether you are consistently eating enough — skipped meals, busy days, or underfueling around workouts may be holding you back.';
          }
          // --- Out of range for less than 2 weeks ---
          if (movingToward) {
            return isAbove
              ? 'Weight is outside your target zone but successfully heading back down. Stay the course — no drastic changes needed until you are back in range.'
              : 'Weight is outside your target zone but successfully heading back up. Stay the course — no drastic changes needed until you are back in range.';
          }
          if (movingAway) {
            return isAbove
              ? `Weight has breached your upper limit and is still climbing. Cut ~${maintMajorCut} kcal (${walkSplit(maintMajorCut)}) to reverse the trend.`
              : `Weight has breached your lower limit and is still falling. Add ~${maintMajorAdd} kcal immediately to halt the loss and reverse the trend.`;
          }
          if (isAbove) {
            return fluctuating
              ? 'Weight is fluctuating outside your upper limit. Focus on strict dietary consistency for a few days before making large calorie cuts.'
              : `Weight has settled outside your maintenance zone. Cut ~${maintMajorCut} kcal to return to your range.`;
          }
          if (isBelow) {
            return fluctuating
              ? 'Weight is fluctuating outside your lower limit. Focus on regular, structured meals before blindly adding calories.'
              : `Weight has settled outside your maintenance zone. Add ~${maintMajorAdd} kcal — a daily snack or slightly larger portions — to return to your range.`;
          }
        }

        // --- 2. IN-RANGE, HIGH DRIFT (>MAINT_FAST_DRIFT_PCT% BW/week) ---
        if (drifting && bwPct > MAINT_FAST_DRIFT_PCT) {
          if (movingAway) {
            return isGaining
              ? `Drifting rapidly toward your upper limit. Cut ~${maintMajorCut} kcal (${walkSplit(maintMajorCut)}) to correct course before you breach the zone.`
              : `Drifting rapidly toward your lower limit. Add ~${maintMajorAdd} kcal — an extra meal or calorie-dense snack — to stabilize.`;
          }
          if (movingToward) {
            return isGaining
              ? "Correcting quickly upward toward target. Good progress, but ease off soon so you don't overshoot."
              : "Correcting quickly downward toward target. Good progress, but ease off soon so you don't overshoot.";
          }
          if (onTarget) {
            if (fluctuating) {
              return 'Weight is right on target but swinging rapidly. Focus on strict hydration and sodium consistency.';
            }
            return isGaining
              ? `Weight is near target but trending up quickly. Trim ~${maintMajorCut} kcal now to prevent a larger correction later.`
              : `Weight is near target but trending down quickly. Add ~${maintMajorAdd} kcal to avoid drifting below range.`;
          }
        }

        // --- 3. IN-RANGE, MODERATE DRIFT (significant slope, below the fast threshold) ---
        if (drifting) {
          if (movingAway) {
            if (fluctuating) {
              return isGaining
                ? 'Drifting upward with high variability. Tighten up meal consistency and watch sodium intake.'
                : 'Drifting downward with high variability. Ensure consistent meal timing and adequate calories.';
            }
            return isGaining
              ? `Slowly trending toward the top of your range. Trim ~${maintMinorStep} kcal — like skipping a liquid calorie or adding a short walk — to level off.`
              : `Slowly trending toward the bottom of your range. Add ~${maintMinorStep} kcal — a small snack or slightly larger portion — to support recovery.`;
          }
          if (movingToward) {
            if (fluctuating) {
              return 'Trending back toward target, but with high variability. Focus on steady habits to smooth the trend.';
            }
            return "Trending back toward target. Stay the course but monitor so you don't overshoot.";
          }
          if (onTarget) {
            if (fluctuating) {
              return 'Near target but weight is swinging. Keep meal timing and hydration consistent to smooth things out.';
            }
            return isGaining
              ? `Near target with a slight upward drift. A ~${maintMinorStep} kcal trim (${walkSplit(maintMinorStep)}) this week should level it off.`
              : `Near target with a slight downward drift. Add ~${maintMinorStep} kcal — a small snack — to level off.`;
          }
        }

        // --- Low drift / flat ---
        if (fluctuating) {
          return 'Weight is fluctuating near target. Review sodium, sleep, and stress — these often drive short-term swings.';
        }

        if (stable) {
          if (onTarget) return 'Excellent stability right on target. Maintain your current routine.';
          if (isAbove) return `Weight is stable but sitting near the top edge of your range. Trim ~${maintMinorStep} kcal to realign it.`;
          if (isBelow) return `Weight is stable but sitting near the bottom edge of your range. Add ~${maintMinorStep} kcal to realign it.`;
        }

        if (moderate) {
          if (onTarget) return 'Good stability near target. Minor day-to-day fluctuations are normal — stay the course.';
          if (isAbove) return `Moderate stability, slowly nearing the top edge of your range. Keep meal timing consistent and trim ~${maintMinorStep} kcal.`;
          if (isBelow) return `Moderate stability, slowly nearing the bottom edge of your range. Keep meal timing consistent and add ~${maintMinorStep} kcal.`;
        }

        if (noData) {
          if (onTarget) return 'Weight is near target, but more data is needed to assess stability. Keep logging daily.';
          return 'Weight is slightly off target. Keep logging daily to track this trend before making adjustments.';
        }

        return 'Weight is generally on track. Keep doing what works — consistency is the goal here.';
      }
    }
  }
}
