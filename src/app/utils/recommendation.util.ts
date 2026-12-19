import { kcalToSteps, weeklyPctToDailyKcal } from '../constants/coaching.constants';
import { RECOMMENDATION_MESSAGES, type RecommendationId } from '../constants/recommendation-messages.constants';
import { MAINT_FAST_DRIFT_PCT, RATE_MIN_ENTRIES, RATE_OUTDATED_AFTER_DAYS } from '../constants/trend.constants';
import { MS_PER_DAY } from '../constants/time.constants';
import type { Goal } from '../models/domain/goal.model';
import { StabilityLevel } from '../models/domain/stability-level.model';
import type { UserSettingsExtended } from '../models/domain/user-settings-extended.model';
import type { WeightEntry } from '../models/domain/weight-entry.model';
import { todayLocalMidnightMs } from './date-converter.util';
import { hasMinRecentEntriesForMetrics } from './entry-freshness.util';
import { isWithinPercentage } from './percentage.util';
import type { RateAssessment } from './rate-estimate.util';

export function getRecommendationMessage(id: RecommendationId, params: Record<string, string | number> = {}): string {
  return (RECOMMENDATION_MESSAGES.get(id) ?? '').replace(/\{(\w+)\}/g, (_, key: string) => String(params[key]));
}

export function calculateRecommendation(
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
    return getRecommendationMessage('no-goal');
  }

  const atGoalStart = activeGoal.startDateMs > todayLocalMidnightMs() - RATE_OUTDATED_AFTER_DAYS * MS_PER_DAY;

  if (!hasMinRecentEntriesForMetrics(entriesAfterGoalStart)) {
    if (!atGoalStart) {
      return getRecommendationMessage('logs-outdated');
    }
    return getRecommendationMessage('new-goal-start', { minEntries: RATE_MIN_ENTRIES });
  }
  if (!rate) {
    const remainingLogs = RATE_MIN_ENTRIES - entriesAfterGoalStart.length;
    const timeWord = remainingLogs === 1 ? 'time' : 'times';
    return getRecommendationMessage('rate-not-ready', { remainingLogs, timeWord });
  }
  if (trendWeight == null || userSettings == null) {
    return getRecommendationMessage('start-logging');
  }

  const goalWeight = activeGoal.goalWeight;
  const goalType = activeGoal.type;
  const weightUnit = userSettings.weightUnit;

  // prettier-ignore
  const { maxLossRate, idealLossFloorPct, steadyLossFloorPct, idealGainFloorPct, idealGainCeilingPct, deficitStep, surplusStep, minorDeficitStep, minorSurplusStep, maintMinorStep, maintMajorCut, maintMajorAdd, customAdvice, maintRange } = userSettings.coaching;

  if (goalReached) {
    return getRecommendationMessage('goal-reached');
  }

  // Loss/gain advice is built on the rate, so don't give any when the rate can't be told apart from noise.
  // Maintenance still works: range breaches use the trend offset, not the slope.
  if (goalType !== 'Maintenance' && rate.inconclusive) {
    const isWord = atGoalStart ? 'is still' : 'is';
    return getRecommendationMessage('rate-uncertain', { isWord });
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
    getRecommendationMessage('split-into-steps', {
      halfKcal: half(kcal),
      steps: kcalToSteps(kcal / 2, trendWeight, weightUnit).toLocaleString('en-US'),
    });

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
      const nearLossGoal = goalWeight != null && isWithinPercentage(trendWeight - goalWeight, goalWeight, 0.01);

      // 1. Moving Backwards
      if (isGaining) {
        if (scheduleStatus === 'behind') {
          return getRecommendationMessage('loss-backwards-behind', { scheduleLabel }) + customAdvice;
        }
        return getRecommendationMessage('loss-backwards') + customAdvice;
      }

      // 2. Too Fast
      if (bwPct > maxLossRate) {
        if (nearLossGoal) {
          return getRecommendationMessage('loss-too-fast-near-goal');
        }
        if (scheduleStatus === 'ahead') {
          return getRecommendationMessage('loss-too-fast-ahead', { maxLossRate, scheduleLabel });
        }
        return getRecommendationMessage('loss-too-fast', { maxLossRate }) + customAdvice;
      }

      // 3. Ideal Range
      if (bwPct >= idealLossFloorPct) {
        if (nearLossGoal) {
          return getRecommendationMessage('loss-ideal-near-goal');
        }
        if (scheduleStatus === 'behind') {
          return getRecommendationMessage('loss-ideal-behind', { scheduleLabel });
        }
        return getRecommendationMessage('loss-ideal');
      }

      // 4. Steady / Slightly Slow
      if (bwPct >= steadyLossFloorPct) {
        if (nearLossGoal) {
          return getRecommendationMessage('loss-steady-near-goal', { minorDeficitStep });
        }
        if (scheduleStatus === 'behind') {
          if (stallWeeks >= 3) {
            return getRecommendationMessage('loss-steady-stalled-3');
          }
          if (stallWeeks >= 2) {
            return getRecommendationMessage('loss-steady-stalled-2');
          }
          return getRecommendationMessage('loss-steady-behind', { scheduleLabel, deficitStep }) + customAdvice;
        }
        return getRecommendationMessage('loss-steady', { minorDeficitStep, split: walkSplit(minorDeficitStep) });
      }

      // 5. Very Slow
      if (isLosing) {
        if (nearLossGoal) {
          return getRecommendationMessage('loss-slow-near-goal', { minorDeficitStep });
        }
        if (stallWeeks >= 3) {
          return getRecommendationMessage('loss-slow-stalled-3');
        }
        if (stallWeeks >= 2) {
          return getRecommendationMessage('loss-slow-stalled-2');
        }
        if (scheduleStatus === 'behind') {
          return (
            getRecommendationMessage('loss-slow-behind', { scheduleLabel, deficitStep, split: walkSplit(deficitStep) }) + customAdvice
          );
        }
        return getRecommendationMessage('loss-slow', { minorDeficitStep, split: walkSplit(minorDeficitStep) }) + customAdvice;
      }

      // 6. Flat / Stalled
      if (nearLossGoal) {
        return getRecommendationMessage('loss-flat-near-goal', { minorDeficitStep });
      }
      if (stallWeeks >= 3) {
        return getRecommendationMessage('loss-flat-stalled-3');
      }
      if (stallWeeks >= 2) {
        return getRecommendationMessage('loss-flat-stalled-2');
      }
      if (scheduleStatus === 'behind') {
        return getRecommendationMessage('loss-flat-behind', { scheduleLabel, deficitStep, split: walkSplit(deficitStep) }) + customAdvice;
      }
      return getRecommendationMessage('loss-flat', { minorDeficitStep, split: walkSplit(minorDeficitStep) }) + customAdvice;
    }

    case 'Lean Gain': {
      const nearGainGoal = goalWeight != null && goalWeight > 0 && (goalWeight - trendWeight) / goalWeight < 0.005;

      // 1. Moving Backwards
      if (isLosing) {
        if (scheduleStatus === 'behind') {
          return getRecommendationMessage('gain-losing-behind', { scheduleLabel, catchUpSurplus }) + customAdvice;
        }
        return getRecommendationMessage('gain-losing') + customAdvice;
      }

      // 2. Above Ceiling (Gaining Too Fast)
      if (bwPct > idealGainCeilingPct) {
        if (nearGainGoal) {
          return getRecommendationMessage('gain-ceiling-near-goal', { idealGainCeilingPct });
        }
        if (scheduleStatus === 'ahead') {
          return getRecommendationMessage('gain-ceiling-ahead', { idealGainCeilingPct, scheduleLabel, surplusStep });
        }
        return getRecommendationMessage('gain-ceiling', { bwPct: bwPct.toFixed(2), idealGainCeilingPct, minorSurplusStep }) + customAdvice;
      }

      // 3. Optimal Lean-Gain Band
      if (bwPct >= idealGainFloorPct) {
        if (nearGainGoal) {
          return getRecommendationMessage('gain-optimal-near-goal');
        }
        if (scheduleStatus === 'behind') {
          return getRecommendationMessage('gain-optimal-behind', { scheduleLabel });
        }
        return getRecommendationMessage('gain-optimal');
      }

      // 4. Slow
      if (isGaining) {
        if (nearGainGoal) {
          return getRecommendationMessage('gain-slow-near-goal', { minorSurplusStep });
        }
        if (scheduleStatus === 'behind') {
          if (stallWeeks >= 3) {
            return getRecommendationMessage('gain-slow-stalled-3');
          }
          if (stallWeeks >= 2) {
            return getRecommendationMessage('gain-slow-stalled-2');
          }
          return getRecommendationMessage('gain-slow-behind', { scheduleLabel, surplusStep }) + customAdvice;
        }
        return getRecommendationMessage('gain-slow', { minorSurplusStep }) + customAdvice;
      }

      // 5. Flat / Stalled
      if (nearGainGoal) {
        return getRecommendationMessage('gain-flat-near-goal', { minorSurplusStep });
      }
      if (stallWeeks >= 3) {
        return getRecommendationMessage('gain-flat-stalled-3');
      }
      if (stallWeeks >= 2) {
        return getRecommendationMessage('gain-flat-stalled-2');
      }
      if (scheduleStatus === 'behind') {
        return getRecommendationMessage('gain-flat-behind', { scheduleLabel, catchUpSurplus }) + customAdvice;
      }
      return getRecommendationMessage('gain-flat', { minorSurplusStep }) + customAdvice;
    }

    // prettier-ignore
    case 'Maintenance': {
      if (goalWeight == null || maintRange == null || maintRange <= 0) {
        return getRecommendationMessage('maint-no-target');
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
          return getRecommendationMessage(isAbove ? 'maint-sat-above-3-weeks' : 'maint-sat-below-3-weeks');
        }
        if (!movingToward && maintenanceOutOfRangeWeeks >= 2) {
          return getRecommendationMessage(isAbove ? 'maint-stuck-above-2-weeks' : 'maint-stuck-below-2-weeks');
        }
        // --- Out of range for less than 2 weeks ---
        if (movingToward) {
          return getRecommendationMessage(isAbove ? 'maint-returning-from-above' : 'maint-returning-from-below');
        }
        if (movingAway) {
          return isAbove
            ? getRecommendationMessage('maint-breach-climbing', { maintMajorCut, split: walkSplit(maintMajorCut) })
            : getRecommendationMessage('maint-breach-falling', { maintMajorAdd });
        }
        if (isAbove) {
          return fluctuating
            ? getRecommendationMessage('maint-breach-above-fluctuating')
            : getRecommendationMessage('maint-breach-above-settled', { maintMajorCut });
        }
        if (isBelow) {
          return fluctuating
            ? getRecommendationMessage('maint-breach-below-fluctuating')
            : getRecommendationMessage('maint-breach-below-settled', { maintMajorAdd });
        }
      }

      // --- 2. IN-RANGE, HIGH DRIFT (>MAINT_FAST_DRIFT_PCT% BW/week) ---
      if (drifting && bwPct > MAINT_FAST_DRIFT_PCT) {
        if (movingAway) {
          return isGaining
            ? getRecommendationMessage('maint-fast-away-above', { maintMajorCut, split: walkSplit(maintMajorCut) })
            : getRecommendationMessage('maint-fast-away-below', { maintMajorAdd });
        }
        if (movingToward) {
          return getRecommendationMessage(isGaining ? 'maint-fast-correcting-up' : 'maint-fast-correcting-down');
        }
        if (onTarget) {
          if (fluctuating) {
            return getRecommendationMessage('maint-fast-ontarget-fluctuating');
          }
          return isGaining
            ? getRecommendationMessage('maint-fast-ontarget-up', { maintMajorCut })
            : getRecommendationMessage('maint-fast-ontarget-down', { maintMajorAdd });
        }
      }

      // --- 3. IN-RANGE, MODERATE DRIFT (significant slope, below the fast threshold) ---
      if (drifting) {
        if (movingAway) {
          if (fluctuating) {
            return getRecommendationMessage(isGaining ? 'maint-drift-away-fluctuating-up' : 'maint-drift-away-fluctuating-down');
          }
          return isGaining
            ? getRecommendationMessage('maint-drift-away-up', { maintMinorStep })
            : getRecommendationMessage('maint-drift-away-down', { maintMinorStep });
        }
        if (movingToward) {
          if (fluctuating) {
            return getRecommendationMessage('maint-drift-toward-fluctuating');
          }
          return getRecommendationMessage('maint-drift-toward');
        }
        if (onTarget) {
          if (fluctuating) {
            return getRecommendationMessage('maint-drift-ontarget-fluctuating');
          }
          return isGaining
            ? getRecommendationMessage('maint-drift-ontarget-up', { maintMinorStep, split: walkSplit(maintMinorStep) })
            : getRecommendationMessage('maint-drift-ontarget-down', { maintMinorStep });
        }
      }

      // --- Low drift / flat ---
      if (fluctuating) {
        return getRecommendationMessage('maint-fluctuating');
      }

      if (stable) {
        if (onTarget) return getRecommendationMessage('maint-stable-ontarget');
        if (isAbove) return getRecommendationMessage('maint-stable-above', { maintMinorStep });
        if (isBelow) return getRecommendationMessage('maint-stable-below', { maintMinorStep });
      }

      if (moderate) {
        if (onTarget) return getRecommendationMessage('maint-moderate-ontarget');
        if (isAbove) return getRecommendationMessage('maint-moderate-above', { maintMinorStep });
        if (isBelow) return getRecommendationMessage('maint-moderate-below', { maintMinorStep });
      }

      if (noData) {
        if (onTarget) return getRecommendationMessage('maint-nodata-ontarget');
        return getRecommendationMessage('maint-nodata-off');
      }

      return getRecommendationMessage('maint-generic');
    }
  }
}
