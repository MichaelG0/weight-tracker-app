import { MS_PER_DAY } from 'src/app/constants/time.constants';
import type { Goal } from 'src/app/models/domain/goal.model';

/** Weekly rate (% of start weight) implied by a goal's weights and dates. Null when there is no rate (e.g. maintenance). */
export function goalRatePct(goal: Pick<Goal, 'startWeight' | 'goalWeight' | 'startDateMs' | 'goalDateMs'>): number | null {
  if (!goal.startWeight) return null;
  const weeks = (goal.goalDateMs - goal.startDateMs) / (7 * MS_PER_DAY);
  const totalChange = Math.abs(goal.goalWeight - goal.startWeight);
  if (weeks <= 0 || totalChange === 0) return null;
  return (totalChange / weeks / goal.startWeight) * 100;
}

/** Weekly rate (% of start weight) implied by a goal's weights and dates, rounded to 2 decimal places. Null when there is no rate (e.g. maintenance). */
export function goalRatePctRounded(goal: Pick<Goal, 'startWeight' | 'goalWeight' | 'startDateMs' | 'goalDateMs'>): number | null {
  const ratePct = goalRatePct(goal);
  return ratePct != null ? parseFloat(ratePct.toFixed(2)) : null;
}
