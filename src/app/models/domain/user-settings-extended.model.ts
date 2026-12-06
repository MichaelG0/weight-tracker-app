import { UserSettings } from './user-settings.model';

export interface UserSettingsExtended extends UserSettings {
  coaching: {
    maintRangePct: number;
    maintRange: number;
    scheduleToleranceWeeks: number;
    rangeCap: number;
    noiseFloor: number;
    idealLossFloorPct: number;
    steadyLossFloorPct: number;
    maxLossRate: number;
    idealGainFloorPct: number;
    idealGainCeilingPct: number;
    deficitStep: number;
    surplusStep: number;
    minorDeficitStep: number;
    minorSurplusStep: number;
    maintMinorStep: number;
    maintMajorCut: number;
    maintMajorAdd: number;
    customAdvice: string;
  };
}
