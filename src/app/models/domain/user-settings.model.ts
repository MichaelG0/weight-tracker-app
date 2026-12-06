import { ActivityLevel } from './activity-level.model';
import { Experience } from './experience.model';
import { HeightFtIn } from './height-ft-in.model';
import { HeightUnit } from './height-unit.model';
import { WeightUnit } from './weight-unit.model';

export interface UserSettings {
  name?: string;
  birthDate?: string; // YYYY-MM-DD
  gender?: string;
  heightCm?: number;
  heightFtIn?: HeightFtIn;
  weightUnit: WeightUnit;
  heightUnit: HeightUnit;
  activityLevel?: ActivityLevel;
  experience?: Experience;
}
