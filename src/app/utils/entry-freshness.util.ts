import { RATE_OUTDATED_AFTER_DAYS } from '../constants/trend.constants';
import type { WeightEntry } from '../models/domain/weight-entry.model';
import { todayLocalMidnightMs } from './date-converter.util';

export function hasMinRecentEntriesForMetrics(entriesAfterGoalStart: WeightEntry[]): boolean {
  if (!entriesAfterGoalStart.length) return false;
  const cutoffMs = todayLocalMidnightMs() - RATE_OUTDATED_AFTER_DAYS * 86400000;
  // Entries are sorted ascending, so the newest one tells us whether any falls inside the window.
  return entriesAfterGoalStart[entriesAfterGoalStart.length - 1].dateMs >= cutoffMs;
}
