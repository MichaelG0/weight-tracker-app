import { GoalType } from './goal-type.model';

export interface Goal {
  id: number;
  startWeight: number;
  goalWeight: number;
  startDate: string; // ISO-8601
  startDateMs: number; // local ms
  goalDate: string; // ISO-8601
  goalDateMs: number; // local ms
  type: GoalType;
}
