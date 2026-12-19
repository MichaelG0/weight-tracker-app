import type { GoalType } from '../models/domain/goal-type.model';
import {
  RATE_FLAT_SE_MULTIPLIER,
  RATE_HIGH_SE_MIN_PCT,
  RATE_LOOKBACK_DAYS_LOSS,
  RATE_LOOKBACK_DAYS_STEADY,
  RATE_MAX_SE_PCT,
  RATE_MIN_ENTRIES,
  RATE_MIN_MEANINGFUL_PCT,
  RATE_NOISE_PRIOR_WEIGHT,
} from '../constants/trend.constants';
import { MS_PER_DAY } from '../constants/time.constants';

export interface RateSample {
  dateMs: number;
  /** Scale weight, in the same unit as `noiseFloor` passed to estimateWeeklyRate. */
  weight: number;
}

export interface RateEstimate {
  /** OLS slope, units per week (negative = losing). */
  rate: number;
  /** Standard error of the slope, units per week. */
  se: number;
  nOfSamples: number;
  spanDays: number;
  maxGapDays: number;
}

/**
 * rising / falling : slope is beyond the threshold (SE-based, or a fixed % when one is given)
 * flat             : slope is not beyond the threshold
 */
export type RateState = 'rising' | 'flat' | 'falling';

export interface RateAssessment {
  state: RateState;
  /** Signed weekly rate as a percentage of trend weight. */
  pctPerWeek: number;
  /** Standard error as a percentage of trend weight per week. */
  sePct: number;
  /**
   * low    : standard error above maxSePct, the magnitude of the rate can't be trusted
   * medium : standard error within maxSePct
   * high   : standard error small enough to resolve the goal's floor rate, but never stricter than RATE_HIGH_SE_MIN_PCT (which is the threshold when there is no floor rate)
   */
  confidence: RateConfidence;
  /** True when the slope is not distinguishable from zero (SE test) and the confidence is low. */
  inconclusive: boolean;
}

export type RateConfidence = 'low' | 'medium' | 'high';

export interface RateAssessmentOptions {
  flatMultiplier?: number;
  maxSePct?: number;
  minMeaningfulPct?: number;
  fixedThresholdPct?: number | null;
  resolvePct?: number | null;
}

/**
 * Shorter lookback for loss (fast signal), longer lookback for gain/maintenance (small rates).
 */
export function rateLookbackDays(goalType: GoalType | null): number {
  return goalType === 'Lean Gain' || goalType === 'Maintenance' ? RATE_LOOKBACK_DAYS_STEADY : RATE_LOOKBACK_DAYS_LOSS;
}

/**
 * OLS fit of weight against time, anchored at the latest sample.
 * The residual SD is softly floored: `noiseFloor` acts as a prior worth
 * `RATE_NOISE_PRIOR_WEIGHT` observations and can still be outweighed by unusually tight data.
 */
export function estimateWeeklyRate(samples: RateSample[], noiseFloor: number): RateEstimate | null {
  const n = samples.length;
  if (n < RATE_MIN_ENTRIES) return null;

  const sorted = [...samples].sort((a, b) => a.dateMs - b.dateMs);
  const latestMs = sorted[n - 1].dateMs;
  const xs = sorted.map(s => (s.dateMs - latestMs) / MS_PER_DAY);
  const ys = sorted.map(s => s.weight);

  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - meanX) ** 2, 0);
  if (sxx === 0) return null;

  const sxy = xs.reduce((s, x, i) => s + (x - meanX) * (ys[i] - meanY), 0);
  const slopePerDay = sxy / sxx;

  const sse = xs.reduce((s, x, i) => s + (ys[i] - (meanY + slopePerDay * (x - meanX))) ** 2, 0);
  const dfRes = Math.max(n - 2, 0);
  const sSample = Math.sqrt(sse / Math.max(dfRes, 1));
  // Pool the sample variance with the floor as a prior: sigma² = (k·floor² + SSE) / (k + df)
  const sShrunk = Math.sqrt((RATE_NOISE_PRIOR_WEIGHT * noiseFloor ** 2 + sse) / (RATE_NOISE_PRIOR_WEIGHT + dfRes));
  // max(): never go BELOW the measured noise, so noisy users are not understated
  const sigma = Math.max(sSample, sShrunk);

  let maxGapDays = 0;
  for (let i = 1; i < n; i++) maxGapDays = Math.max(maxGapDays, xs[i] - xs[i - 1]);

  return {
    rate: slopePerDay * 7,
    se: (sigma / Math.sqrt(sxx)) * 7,
    nOfSamples: n,
    spanDays: xs[n - 1] - xs[0],
    maxGapDays,
  };
}

export function assessRate(
  est: RateEstimate | null,
  trendWeight: number | null,
  options: RateAssessmentOptions = {},
): RateAssessment | null {
  if (!est || trendWeight == null || trendWeight <= 0) return null;

  const {
    flatMultiplier = RATE_FLAT_SE_MULTIPLIER,
    maxSePct = RATE_MAX_SE_PCT,
    minMeaningfulPct = RATE_MIN_MEANINGFUL_PCT,
    fixedThresholdPct = null,
    resolvePct = null,
  } = options;
  const pctPerWeek = (est.rate / trendWeight) * 100;
  const sePct = (est.se / trendWeight) * 100;
  // High confidence needs the SE to resolve the goal's floor rate (resolvePct, % BW/week), but never demands less than
  // RATE_HIGH_SE_MIN_PCT. Without a floor rate (maintenance) RATE_HIGH_SE_MIN_PCT is the threshold.
  const highSePct = Math.min(
    maxSePct,
    resolvePct != null && resolvePct > 0 ? Math.max(resolvePct / flatMultiplier, RATE_HIGH_SE_MIN_PCT) : RATE_HIGH_SE_MIN_PCT,
  );
  const confidence: RateConfidence = sePct <= highSePct ? 'high' : sePct <= maxSePct ? 'medium' : 'low';
  // With a fixed threshold the SE test only feeds `inconclusive`; it no longer decides the state.
  const distinguishable = Math.abs(est.rate) >= flatMultiplier * est.se && Math.abs(pctPerWeek) >= minMeaningfulPct;
  const inconclusive = !distinguishable && confidence === 'low';
  const moving = fixedThresholdPct != null ? Math.abs(pctPerWeek) >= fixedThresholdPct : distinguishable;

  const state: RateState = moving ? (est.rate > 0 ? 'rising' : 'falling') : 'flat';
  return { state, pctPerWeek, sePct, confidence, inconclusive };
}
