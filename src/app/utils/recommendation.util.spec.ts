import { kcalToSteps } from '../constants/coaching.constants';
import {
  RECOMMENDATION_MESSAGES,
  type RecommendationId,
} from '../constants/recommendation-messages.constants';
import { RATE_MIN_ENTRIES, RATE_OUTDATED_AFTER_DAYS } from '../constants/trend.constants';
import { MS_PER_DAY } from '../constants/time.constants';
import type { Goal } from '../models/domain/goal.model';
import { StabilityLevel } from '../models/domain/stability-level.model';
import type { UserSettingsExtended } from '../models/domain/user-settings-extended.model';
import type { WeightEntry } from '../models/domain/weight-entry.model';
import type { RateAssessment } from './rate-estimate.util';
import { calculateRecommendation, getRecommendationMessage } from './recommendation.util';

const CUSTOM_ADVICE = ' Follow the custom coaching advice.';
const NOW = Date.now();

interface RecommendationOptions {
  trendWeight?: number | null;
  rate?: RateAssessment | null;
  goal?: Goal | null;
  entries?: WeightEntry[];
  stability?: StabilityLevel | null;
  settings?: UserSettingsExtended | null;
  projection?: { projectedWeight: number; range: number } | null;
  goalReached?: boolean;
  stallWeeks?: number;
  maintenanceOutOfRangeWeeks?: number;
}

interface RecommendationCase {
  name: string;
  id: RecommendationId;
  options?: RecommendationOptions;
  params?: Record<string, string | number>;
}

function coachingSettings(
  coaching: Partial<UserSettingsExtended['coaching']> = {},
): UserSettingsExtended {
  return {
    weightUnit: 'kg',
    heightUnit: 'cm',
    coaching: {
      maintRangePct: 2,
      maintRange: 1.5,
      scheduleToleranceWeeks: 1,
      rangeCap: 5,
      noiseFloor: 0.5,
      idealLossFloorPct: 0.25,
      steadyLossFloorPct: 0.1,
      maxLossRate: 1,
      idealGainFloorPct: 0.1,
      idealGainCeilingPct: 0.5,
      deficitStep: 200,
      surplusStep: 200,
      minorDeficitStep: 100,
      minorSurplusStep: 100,
      maintMinorStep: 100,
      maintMajorCut: 200,
      maintMajorAdd: 200,
      customAdvice: '',
      ...coaching,
    },
  };
}

function rate(
  state: RateAssessment['state'],
  pctPerWeek = 0,
  sePct = 0.1,
  inconclusive = false,
): RateAssessment {
  return {
    state,
    pctPerWeek,
    sePct,
    confidence: 'medium',
    inconclusive,
  };
}

function goal(type: Goal['type'], overrides: Partial<Goal> = {}): Goal {
  return {
    id: 1,
    startWeight: 80,
    goalWeight: type === 'Weight Loss' ? 70 : type === 'Lean Gain' ? 90 : 80,
    startDate: '2026-10-01',
    startDateMs: NOW - 30 * MS_PER_DAY,
    goalDate: '2027-03-01',
    goalDateMs: NOW + 90 * MS_PER_DAY,
    type,
    ...overrides,
  };
}

function entry(dateMs = NOW): WeightEntry {
  return {
    id: 1,
    date: '2026-12-07',
    dateMs,
    weight: 80,
    trend: 80,
  };
}

function projectionFor(
  type: Goal['type'],
  status: 'ahead' | 'behind',
  offTrack: boolean,
  trendWeight = 80,
): { projectedWeight: number; range: number } {
  const deviation = offTrack ? 4 : 2.5;
  const actualIsAhead = status === 'ahead';
  const actualIsHigher =
    (type === 'Weight Loss' && !actualIsAhead) || (type !== 'Weight Loss' && actualIsAhead);

  return {
    projectedWeight: actualIsHigher ? trendWeight - deviation : trendWeight + deviation,
    range: 3,
  };
}

function splitIntoSteps(kcal: number, trendWeight = 80): string {
  return getRecommendationMessage('split-into-steps', {
    halfKcal: Math.round(kcal / 2),
    steps: kcalToSteps(kcal / 2, trendWeight, 'kg').toLocaleString('en-US'),
  });
}

function recommend(type: Goal['type'] = 'Weight Loss', options: RecommendationOptions = {}): string {
  const defaultEntries = [entry()];
  const defaultRate = rate('flat');
  const defaultGoal = goal(type);

  return calculateRecommendation(
    options.trendWeight === undefined ? 80 : options.trendWeight,
    options.rate === undefined ? defaultRate : options.rate,
    options.goal === undefined ? defaultGoal : options.goal,
    options.entries ?? defaultEntries,
    options.stability ?? null,
    options.settings === undefined ? coachingSettings() : options.settings,
    options.projection ?? null,
    options.goalReached ?? false,
    options.stallWeeks ?? 0,
    options.maintenanceOutOfRangeWeeks ?? 0,
  );
}

function expectCase(type: Goal['type'], testCase: RecommendationCase): void {
  expect(recommend(type, testCase.options)).withContext(testCase.name).toBe(
    getRecommendationMessage(testCase.id, testCase.params),
  );
}

describe('calculateRecommendation', () => {
  const prerequisiteCases: RecommendationCase[] = [
    {
      name: 'asks the user to set a goal',
      id: 'no-goal',
      options: { goal: null },
    },
    {
      name: 'reports outdated logs',
      id: 'logs-outdated',
      options: { entries: [entry(NOW - (RATE_OUTDATED_AFTER_DAYS + 1) * MS_PER_DAY)] },
    },
    {
      name: 'asks for enough logs at the start of a new goal',
      id: 'new-goal-start',
      options: {
        goal: goal('Weight Loss', { startDateMs: NOW - MS_PER_DAY }),
        entries: [entry(NOW - (RATE_OUTDATED_AFTER_DAYS + 1) * MS_PER_DAY)],
      },
      params: { minEntries: RATE_MIN_ENTRIES },
    },
    {
      name: 'reports how many logs are needed for a rate',
      id: 'rate-not-ready',
      options: { rate: null },
      params: { remainingLogs: 1, timeWord: 'time' },
    },
    {
      name: 'asks for weight data before calculating a recommendation',
      id: 'start-logging',
      options: { trendWeight: null },
    },
    {
      name: 'congratulates the user after reaching the goal',
      id: 'goal-reached',
      options: { goalReached: true },
    },
    {
      name: 'waits when an established goal rate is uncertain',
      id: 'rate-uncertain',
      options: { rate: rate('flat', 0, 0.5, true) },
      params: { isWord: 'is' },
    },
    {
      name: 'waits differently for an uncertain rate on a new goal',
      id: 'rate-uncertain',
      options: {
        goal: goal('Weight Loss', { startDateMs: NOW - MS_PER_DAY }),
        rate: rate('flat', 0, 0.5, true),
      },
      params: { isWord: 'is still' },
    },
  ];

  const weightLossCases: RecommendationCase[] = [
    {
      name: 'detects backwards progress behind schedule',
      id: 'loss-backwards-behind',
      options: {
        rate: rate('rising', 0.2),
        projection: projectionFor('Weight Loss', 'behind', true),
      },
      params: { scheduleLabel: 'behind' },
    },
    {
      name: 'detects backwards progress',
      id: 'loss-backwards',
      options: { rate: rate('rising', 0.2) },
    },
    {
      name: 'detects an excessive loss rate near the goal',
      id: 'loss-too-fast-near-goal',
      options: { trendWeight: 70.001, rate: rate('falling', -1.1) },
    },
    {
      name: 'detects an excessive loss rate ahead of schedule',
      id: 'loss-too-fast-ahead',
      options: {
        rate: rate('falling', -1.1),
        projection: projectionFor('Weight Loss', 'ahead', true),
      },
      params: { maxLossRate: 1, scheduleLabel: 'ahead of' },
    },
    {
      name: 'detects an excessive loss rate',
      id: 'loss-too-fast',
      options: { rate: rate('falling', -1.1) },
      params: { maxLossRate: 1 },
    },
    {
      name: 'recognizes the ideal loss rate near the goal',
      id: 'loss-ideal-near-goal',
      options: { trendWeight: 70.001, rate: rate('falling', -0.5) },
    },
    {
      name: 'recognizes the ideal loss rate behind schedule',
      id: 'loss-ideal-behind',
      options: {
        rate: rate('falling', -0.5),
        projection: projectionFor('Weight Loss', 'behind', false),
      },
      params: { scheduleLabel: 'falling behind' },
    },
    {
      name: 'recognizes the ideal loss rate',
      id: 'loss-ideal',
      options: { rate: rate('falling', -0.5) },
    },
    {
      name: 'recognizes steady loss near the goal',
      id: 'loss-steady-near-goal',
      options: { trendWeight: 70.001, rate: rate('falling', -0.15) },
      params: { minorDeficitStep: 100 },
    },
    {
      name: 'escalates three stalled weeks of steady loss',
      id: 'loss-steady-stalled-3',
      options: {
        rate: rate('falling', -0.15),
        projection: projectionFor('Weight Loss', 'behind', false),
        stallWeeks: 3,
      },
    },
    {
      name: 'escalates two stalled weeks of steady loss',
      id: 'loss-steady-stalled-2',
      options: {
        rate: rate('falling', -0.15),
        projection: projectionFor('Weight Loss', 'behind', false),
        stallWeeks: 2,
      },
    },
    {
      name: 'recognizes steady loss behind schedule',
      id: 'loss-steady-behind',
      options: {
        rate: rate('falling', -0.15),
        projection: projectionFor('Weight Loss', 'behind', false),
      },
      params: { scheduleLabel: 'falling behind', deficitStep: 200 },
    },
    {
      name: 'recognizes steady loss',
      id: 'loss-steady',
      options: { rate: rate('falling', -0.15) },
      params: { minorDeficitStep: 100, split: splitIntoSteps(100) },
    },
    {
      name: 'recognizes slow loss near the goal',
      id: 'loss-slow-near-goal',
      options: { trendWeight: 70.001, rate: rate('falling', -0.05) },
      params: { minorDeficitStep: 100 },
    },
    {
      name: 'escalates three stalled weeks of slow loss',
      id: 'loss-slow-stalled-3',
      options: { rate: rate('falling', -0.05), stallWeeks: 3 },
    },
    {
      name: 'escalates two stalled weeks of slow loss',
      id: 'loss-slow-stalled-2',
      options: { rate: rate('falling', -0.05), stallWeeks: 2 },
    },
    {
      name: 'recognizes slow loss behind schedule',
      id: 'loss-slow-behind',
      options: {
        rate: rate('falling', -0.05),
        projection: projectionFor('Weight Loss', 'behind', true),
      },
      params: {
        scheduleLabel: 'behind',
        deficitStep: 200,
        split: splitIntoSteps(200),
      },
    },
    {
      name: 'recognizes slow loss',
      id: 'loss-slow',
      options: { rate: rate('falling', -0.05) },
      params: { minorDeficitStep: 100, split: splitIntoSteps(100) },
    },
    {
      name: 'recognizes a flat trend near the goal',
      id: 'loss-flat-near-goal',
      options: { trendWeight: 70.001 },
      params: { minorDeficitStep: 100 },
    },
    {
      name: 'escalates a flat trend after three weeks',
      id: 'loss-flat-stalled-3',
      options: { stallWeeks: 3 },
    },
    {
      name: 'escalates a flat trend after two weeks',
      id: 'loss-flat-stalled-2',
      options: { stallWeeks: 2 },
    },
    {
      name: 'recognizes a flat trend behind schedule',
      id: 'loss-flat-behind',
      options: { projection: projectionFor('Weight Loss', 'behind', false) },
      params: {
        scheduleLabel: 'falling behind',
        deficitStep: 200,
        split: splitIntoSteps(200),
      },
    },
    {
      name: 'recognizes a flat trend',
      id: 'loss-flat',
      params: { minorDeficitStep: 100, split: splitIntoSteps(100) },
    },
  ];

  const leanGainCases: RecommendationCase[] = [
    {
      name: 'detects weight loss behind a lean-gain schedule',
      id: 'gain-losing-behind',
      options: {
        rate: rate('falling', -0.2),
        projection: projectionFor('Lean Gain', 'behind', true),
      },
      params: { scheduleLabel: 'behind', catchUpSurplus: 300 },
    },
    {
      name: 'detects weight loss during lean gain',
      id: 'gain-losing',
      options: { rate: rate('falling', -0.2) },
    },
    {
      name: 'detects a fast gain near the goal',
      id: 'gain-ceiling-near-goal',
      options: { trendWeight: 89.99, rate: rate('rising', 0.6) },
      params: { idealGainCeilingPct: 0.5 },
    },
    {
      name: 'detects a fast gain ahead of schedule',
      id: 'gain-ceiling-ahead',
      options: {
        rate: rate('rising', 0.6),
        projection: projectionFor('Lean Gain', 'ahead', true),
      },
      params: { idealGainCeilingPct: 0.5, scheduleLabel: 'ahead of', surplusStep: 200 },
    },
    {
      name: 'detects a fast gain',
      id: 'gain-ceiling',
      options: { rate: rate('rising', 0.6) },
      params: {
        bwPct: '0.60',
        idealGainCeilingPct: 0.5,
        minorSurplusStep: 100,
      },
    },
    {
      name: 'recognizes an optimal gain near the goal',
      id: 'gain-optimal-near-goal',
      options: { trendWeight: 89.99, rate: rate('rising', 0.2) },
    },
    {
      name: 'recognizes an optimal gain behind schedule',
      id: 'gain-optimal-behind',
      options: {
        rate: rate('rising', 0.2),
        projection: projectionFor('Lean Gain', 'behind', false),
      },
      params: { scheduleLabel: 'falling behind' },
    },
    {
      name: 'recognizes an optimal gain',
      id: 'gain-optimal',
      options: { rate: rate('rising', 0.2) },
    },
    {
      name: 'recognizes slow gain near the goal',
      id: 'gain-slow-near-goal',
      options: { trendWeight: 89.99, rate: rate('rising', 0.05) },
      params: { minorSurplusStep: 100 },
    },
    {
      name: 'escalates three stalled weeks of slow gain',
      id: 'gain-slow-stalled-3',
      options: {
        rate: rate('rising', 0.05),
        projection: projectionFor('Lean Gain', 'behind', false),
        stallWeeks: 3,
      },
    },
    {
      name: 'escalates two stalled weeks of slow gain',
      id: 'gain-slow-stalled-2',
      options: {
        rate: rate('rising', 0.05),
        projection: projectionFor('Lean Gain', 'behind', false),
        stallWeeks: 2,
      },
    },
    {
      name: 'recognizes slow gain behind schedule',
      id: 'gain-slow-behind',
      options: {
        rate: rate('rising', 0.05),
        projection: projectionFor('Lean Gain', 'behind', false),
      },
      params: { scheduleLabel: 'falling behind', surplusStep: 200 },
    },
    {
      name: 'recognizes slow gain',
      id: 'gain-slow',
      options: { rate: rate('rising', 0.05) },
      params: { minorSurplusStep: 100 },
    },
    {
      name: 'recognizes a flat gain trend near the goal',
      id: 'gain-flat-near-goal',
      options: { trendWeight: 89.99 },
      params: { minorSurplusStep: 100 },
    },
    {
      name: 'escalates a flat gain trend after three weeks',
      id: 'gain-flat-stalled-3',
      options: { stallWeeks: 3 },
    },
    {
      name: 'escalates a flat gain trend after two weeks',
      id: 'gain-flat-stalled-2',
      options: { stallWeeks: 2 },
    },
    {
      name: 'recognizes a flat gain trend behind schedule',
      id: 'gain-flat-behind',
      options: { projection: projectionFor('Lean Gain', 'behind', false) },
      params: { scheduleLabel: 'falling behind', catchUpSurplus: 300 },
    },
    {
      name: 'recognizes a flat gain trend',
      id: 'gain-flat',
      params: { minorSurplusStep: 100 },
    },
  ];

  const maintenanceCases: RecommendationCase[] = [
    {
      name: 'requires a valid maintenance range',
      id: 'maint-no-target',
      options: { settings: coachingSettings({ maintRange: 0 }) },
    },
    {
      name: 'escalates three weeks above range',
      id: 'maint-sat-above-3-weeks',
      options: { trendWeight: 82, maintenanceOutOfRangeWeeks: 3 },
    },
    {
      name: 'escalates three weeks below range',
      id: 'maint-sat-below-3-weeks',
      options: { trendWeight: 78, maintenanceOutOfRangeWeeks: 3 },
    },
    {
      name: 'escalates two weeks above range',
      id: 'maint-stuck-above-2-weeks',
      options: { trendWeight: 82, maintenanceOutOfRangeWeeks: 2 },
    },
    {
      name: 'escalates two weeks below range',
      id: 'maint-stuck-below-2-weeks',
      options: { trendWeight: 78, maintenanceOutOfRangeWeeks: 2 },
    },
    {
      name: 'recognizes correction from above range',
      id: 'maint-returning-from-above',
      options: { trendWeight: 82, rate: rate('falling', -0.2) },
    },
    {
      name: 'recognizes correction from below range',
      id: 'maint-returning-from-below',
      options: { trendWeight: 78, rate: rate('rising', 0.2) },
    },
    {
      name: 'warns when weight is climbing beyond range',
      id: 'maint-breach-climbing',
      options: { trendWeight: 82, rate: rate('rising', 0.2) },
      params: { maintMajorCut: 200, split: splitIntoSteps(200) },
    },
    {
      name: 'warns when weight is falling beyond range',
      id: 'maint-breach-falling',
      options: { trendWeight: 78, rate: rate('falling', -0.2) },
      params: { maintMajorAdd: 200 },
    },
    {
      name: 'handles fluctuation above range',
      id: 'maint-breach-above-fluctuating',
      options: { trendWeight: 82, stability: StabilityLevel.FLUCTUATING },
    },
    {
      name: 'handles settled weight above range',
      id: 'maint-breach-above-settled',
      options: { trendWeight: 82, stability: StabilityLevel.STABLE },
      params: { maintMajorCut: 200 },
    },
    {
      name: 'handles fluctuation below range',
      id: 'maint-breach-below-fluctuating',
      options: { trendWeight: 78, stability: StabilityLevel.FLUCTUATING },
    },
    {
      name: 'handles settled weight below range',
      id: 'maint-breach-below-settled',
      options: { trendWeight: 78, stability: StabilityLevel.STABLE },
      params: { maintMajorAdd: 200 },
    },
    {
      name: 'recognizes fast drift above target',
      id: 'maint-fast-away-above',
      options: { trendWeight: 81.2, rate: rate('rising', 0.6) },
      params: { maintMajorCut: 200, split: splitIntoSteps(200) },
    },
    {
      name: 'recognizes fast drift below target',
      id: 'maint-fast-away-below',
      options: { trendWeight: 78.8, rate: rate('falling', -0.6) },
      params: { maintMajorAdd: 200 },
    },
    {
      name: 'recognizes fast upward correction toward target',
      id: 'maint-fast-correcting-up',
      options: { trendWeight: 78.8, rate: rate('rising', 0.6) },
    },
    {
      name: 'recognizes fast downward correction toward target',
      id: 'maint-fast-correcting-down',
      options: { trendWeight: 81.2, rate: rate('falling', -0.6) },
    },
    {
      name: 'handles fast fluctuation on target',
      id: 'maint-fast-ontarget-fluctuating',
      options: {
        trendWeight: 80.1,
        rate: rate('rising', 0.6),
        stability: StabilityLevel.FLUCTUATING,
      },
    },
    {
      name: 'recognizes fast upward drift on target',
      id: 'maint-fast-ontarget-up',
      options: { trendWeight: 80.1, rate: rate('rising', 0.6) },
      params: { maintMajorCut: 200 },
    },
    {
      name: 'recognizes fast downward drift on target',
      id: 'maint-fast-ontarget-down',
      options: { trendWeight: 80.1, rate: rate('falling', -0.6) },
      params: { maintMajorAdd: 200 },
    },
    {
      name: 'handles fluctuating drift above target',
      id: 'maint-drift-away-fluctuating-up',
      options: {
        trendWeight: 81.2,
        rate: rate('rising', 0.2),
        stability: StabilityLevel.FLUCTUATING,
      },
    },
    {
      name: 'handles fluctuating drift below target',
      id: 'maint-drift-away-fluctuating-down',
      options: {
        trendWeight: 78.8,
        rate: rate('falling', -0.2),
        stability: StabilityLevel.FLUCTUATING,
      },
    },
    {
      name: 'recognizes gradual drift above target',
      id: 'maint-drift-away-up',
      options: { trendWeight: 81.2, rate: rate('rising', 0.2) },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'recognizes gradual drift below target',
      id: 'maint-drift-away-down',
      options: { trendWeight: 78.8, rate: rate('falling', -0.2) },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'handles a fluctuating correction toward target',
      id: 'maint-drift-toward-fluctuating',
      options: {
        trendWeight: 81.2,
        rate: rate('falling', -0.2),
        stability: StabilityLevel.FLUCTUATING,
      },
    },
    {
      name: 'recognizes a correction toward target',
      id: 'maint-drift-toward',
      options: { trendWeight: 81.2, rate: rate('falling', -0.2) },
    },
    {
      name: 'handles gradual fluctuation on target',
      id: 'maint-drift-ontarget-fluctuating',
      options: {
        trendWeight: 80.1,
        rate: rate('rising', 0.2),
        stability: StabilityLevel.FLUCTUATING,
      },
    },
    {
      name: 'recognizes gradual upward drift on target',
      id: 'maint-drift-ontarget-up',
      options: { trendWeight: 80.1, rate: rate('rising', 0.2) },
      params: { maintMinorStep: 100, split: splitIntoSteps(100) },
    },
    {
      name: 'recognizes gradual downward drift on target',
      id: 'maint-drift-ontarget-down',
      options: { trendWeight: 80.1, rate: rate('falling', -0.2) },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'handles a fluctuating flat trend',
      id: 'maint-fluctuating',
      options: { stability: StabilityLevel.FLUCTUATING },
    },
    {
      name: 'recognizes stable weight on target',
      id: 'maint-stable-ontarget',
      options: { stability: StabilityLevel.VERY_STABLE },
    },
    {
      name: 'recognizes stable weight above target',
      id: 'maint-stable-above',
      options: { trendWeight: 81.2, stability: StabilityLevel.STABLE },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'recognizes stable weight below target',
      id: 'maint-stable-below',
      options: { trendWeight: 78.8, stability: StabilityLevel.STABLE },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'recognizes moderate stability on target',
      id: 'maint-moderate-ontarget',
      options: { stability: StabilityLevel.MODERATE },
    },
    {
      name: 'recognizes moderate stability above target',
      id: 'maint-moderate-above',
      options: { trendWeight: 81.2, stability: StabilityLevel.MODERATE },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'recognizes moderate stability below target',
      id: 'maint-moderate-below',
      options: { trendWeight: 78.8, stability: StabilityLevel.MODERATE },
      params: { maintMinorStep: 100 },
    },
    {
      name: 'requests more stability data on target',
      id: 'maint-nodata-ontarget',
    },
    {
      name: 'requests more stability data off target',
      id: 'maint-nodata-off',
      options: { trendWeight: 81.2 },
    },
    {
      name: 'uses the fallback for an unknown stability state',
      id: 'maint-generic',
      options: { stability: 'Unknown' as StabilityLevel },
    },
  ];

  const groups: Array<{ type: Goal['type']; cases: RecommendationCase[] }> = [
    { type: 'Weight Loss', cases: prerequisiteCases },
    { type: 'Weight Loss', cases: weightLossCases },
    { type: 'Lean Gain', cases: leanGainCases },
    { type: 'Maintenance', cases: maintenanceCases },
  ];

  for (const group of groups) {
    for (const testCase of group.cases) {
      it(testCase.name, () => {
        expectCase(group.type, testCase);
      });
    }
  }

  it('does not treat a sub-SE rise as backwards weight-loss progress', () => {
    expectCase('Weight Loss', {
      name: 'sub-SE rise',
      id: 'loss-flat',
      options: { rate: rate('rising', 0.05) },
      params: { minorDeficitStep: 100, split: splitIntoSteps(100) },
    });
  });

  it('does not treat a sub-SE fall as backwards lean-gain progress', () => {
    expectCase('Lean Gain', {
      name: 'sub-SE fall',
      id: 'gain-flat',
      options: { rate: rate('falling', -0.05) },
      params: { minorSurplusStep: 100 },
    });
  });

  it('appends custom advice where configured', () => {
    expect(
      recommend('Weight Loss', {
        rate: rate('rising', 0.2),
        settings: coachingSettings({ customAdvice: CUSTOM_ADVICE }),
      }),
    ).toBe(getRecommendationMessage('loss-backwards') + CUSTOM_ADVICE);
  });

  it('covers every recommendation outcome except the internal split fragment', () => {
    const coveredIds = new Set<RecommendationId>();
    for (const group of groups) {
      for (const testCase of group.cases) coveredIds.add(testCase.id);
    }
    const expectedIds = [...RECOMMENDATION_MESSAGES.keys()].filter((id) => id !== 'split-into-steps');
    const missingIds = expectedIds.filter((id) => !coveredIds.has(id));
    const extraIds = [...coveredIds].filter((id) => !RECOMMENDATION_MESSAGES.has(id));

    expect(missingIds).toEqual([]);
    expect(extraIds).toEqual([]);
  });
});
