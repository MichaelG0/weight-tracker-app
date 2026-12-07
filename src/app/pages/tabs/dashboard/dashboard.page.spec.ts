import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { provideRouter } from '@angular/router';

import { Goal } from 'src/app/models/domain/goal.model';
import { UserSettingsExtended } from 'src/app/models/domain/user-settings-extended.model';
import { WeightEntry } from 'src/app/models/domain/weight-entry.model';
import { RateAssessment } from 'src/app/utils/rate-estimate.util';
import { DashboardPage } from './dashboard.page';

describe('DashboardPage', () => {
  let component: DashboardPage;
  let fixture: ComponentFixture<DashboardPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [provideRouter([]), { provide: ModalController, useValue: {} }],
    }).compileComponents();
    fixture = TestBed.createComponent(DashboardPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('rate recommendations', () => {
    const settings: UserSettingsExtended = {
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
      },
    };
    const recentEntry: WeightEntry = {
      id: 1,
      date: '2026-12-07',
      dateMs: Date.now(),
      weight: 80,
      trend: 80,
    };

    function recommendation(goalType: Goal['type'], rate: RateAssessment): string {
      const goal: Goal = {
        id: 1,
        startWeight: 80,
        goalWeight: goalType === 'Weight Loss' ? 70 : 90,
        startDate: '2026-11-01',
        startDateMs: new Date(2026, 10, 1).getTime(),
        goalDate: '2027-03-01',
        goalDateMs: new Date(2027, 2, 1).getTime(),
        type: goalType,
      };

      return component['calculateRecommendation'](80, rate, goal, [recentEntry], null, settings, null, false, 0, 0);
    }

    it('does not call a sub-SE rise backwards progress during weight loss', () => {
      const message = recommendation('Weight Loss', {
        state: 'rising',
        pctPerWeek: 0.05,
        sePct: 0.1,
        confidence: 'medium',
        inconclusive: false,
      });

      expect(message).not.toContain('trending up');
      expect(message).toContain('Weight is flat');
    });

    it('still calls a beyond-SE rise backwards progress during weight loss', () => {
      const message = recommendation('Weight Loss', {
        state: 'rising',
        pctPerWeek: 0.2,
        sePct: 0.1,
        confidence: 'medium',
        inconclusive: false,
      });

      expect(message).toContain('Weight is trending up while in a loss phase');
    });

    it('does not call a sub-SE fall backwards progress during weight gain', () => {
      const message = recommendation('Weight Gain', {
        state: 'falling',
        pctPerWeek: -0.05,
        sePct: 0.1,
        confidence: 'medium',
        inconclusive: false,
      });

      expect(message).not.toContain('Weight is dropping');
      expect(message).toContain('Weight is flat');
    });

    it('still calls a beyond-SE fall backwards progress during weight gain', () => {
      const message = recommendation('Weight Gain', {
        state: 'falling',
        pctPerWeek: -0.2,
        sePct: 0.1,
        confidence: 'medium',
        inconclusive: false,
      });

      expect(message).toContain('Weight is dropping during a gain phase');
    });
  });
});
