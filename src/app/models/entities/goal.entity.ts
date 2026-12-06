import { GoalType } from '../domain/goal-type.model';

export interface GoalDB {
  id: number;
  start_weight_kg: number;
  goal_weight_kg: number;
  start_date: string; // ISO-8601
  goal_date: string; // ISO-8601
  type: GoalType;
}
