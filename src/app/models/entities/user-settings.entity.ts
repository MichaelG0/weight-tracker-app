import { ActivityLevel } from '../domain/activity-level.model';
import { Experience } from '../domain/experience.model';
import { HeightFtIn } from '../domain/height-ft-in.model';
import { HeightUnit } from '../domain/height-unit.model';
import { WeightUnit } from '../domain/weight-unit.model';

export interface UserSettingsDB {
  user_id: number;
  name?: string;
  birth_date?: string; // YYYY-MM-DD
  gender?: string;
  height_cm?: number;
  heightFtIn?: HeightFtIn;
  weight_unit?: WeightUnit;
  height_unit?: HeightUnit;
  activity_level?: ActivityLevel;
  experience?: Experience;
}
