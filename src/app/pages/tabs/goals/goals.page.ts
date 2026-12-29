import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  IonContent,
  IonIcon,
  IonButton,
  IonList,
  IonItem,
  IonLabel,
  IonItemSliding,
  IonItemOptions,
  IonItemOption,
  IonProgressBar,
  IonCard,
  IonCardContent,
  ModalController,
  ToastController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { addOutline, arrowUndoOutline, calendarOutline, flagOutline, trashOutline } from 'ionicons/icons';
import { take } from 'rxjs/operators';
import { SetGoalModalComponent } from 'src/app/components/set-goal-modal/set-goal-modal.component';
import { AppHeaderComponent } from 'src/app/components/app-header/app-header.component';
import { EmptyStateComponent } from 'src/app/components/empty-state/empty-state.component';
import { DatabaseService } from 'src/app/services/db/database.service';
import { Goal } from 'src/app/models/domain/goal.model';
import { DeckCardOptionsDirective } from 'src/app/directives/deck-card-options.directive';
import { SwipeExpandHapticDirective } from 'src/app/directives/swipe-expand-haptic.directive';
import { FormatDatePipe } from '../../../pipes/format-date.pipe';
import { FormatWeightPartsPipe } from '../../../pipes/format-weight-parts.pipe';
import { MS_PER_DAY } from 'src/app/constants/time.constants';
import { todayLocalMidnightDate } from 'src/app/utils/date-converter.util';
import { formatWeight } from 'src/app/utils/unit-conversion.util';
import { PureFnPipe } from '../../../pipes/pure-fn.pipe';

@Component({
  selector: 'app-goals',
  templateUrl: 'goals.page.html',
  styleUrls: ['goals.page.scss'],
  imports: [
    IonContent,
    IonIcon,
    IonButton,
    IonList,
    IonItem,
    IonLabel,
    IonItemSliding,
    IonItemOptions,
    IonItemOption,
    IonProgressBar,
    IonCard,
    IonCardContent,
    DeckCardOptionsDirective,
    SwipeExpandHapticDirective,
    FormatDatePipe,
    FormatWeightPartsPipe,
    AppHeaderComponent,
    EmptyStateComponent,
    PureFnPipe
],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsPage {
  private readonly db = inject(DatabaseService);
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);

  readonly goals = this.db.goals;
  readonly goalsReversed = computed(() => [...this.goals()].reverse());
  readonly weightUnit = this.db.weightUnit;

  readonly activeSummary = computed(() => {
    const goal = this.db.activeGoal();
    const latest = this.db.latestEntry();
    const weightUnit = this.db.weightUnit();

    if (!goal || !latest) return null;

    const current = latest.trend;
    const span = goal.startWeight - goal.goalWeight;
    const pct = span === 0 ? null : Math.round(Math.min(100, Math.max(0, ((goal.startWeight - current) / span) * 100)));
    const toGoRaw = current - goal.goalWeight;
    const toGoText = formatWeight(toGoRaw, weightUnit).text;

    return {
      currentView: formatWeight(current, weightUnit),
      goalWeightView: formatWeight(goal.goalWeight, weightUnit),
      toGo: toGoText.startsWith('-') ? toGoText.slice(1) : toGoText,
      pct,
      daysLeft: Math.max(0, Math.ceil((goal.goalDateMs - todayLocalMidnightDate().getTime()) / MS_PER_DAY)),
    };
  });

  constructor() {
    addIcons({ addOutline, flagOutline, trashOutline, arrowUndoOutline, calendarOutline });
  }

  async openSetGoal(goal?: Goal): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SetGoalModalComponent,
      componentProps: { goal },
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });
    await modal.present();
  }

  async deleteGoal(goal: Goal): Promise<void> {
    this.db.deleteGoal(goal.id).pipe(take(1)).subscribe();

    const toast = await this.toastCtrl.create({
      message: 'Goal deleted',
      duration: 5000,
      swipeGesture: 'vertical',
      position: 'bottom',
      buttons: [
        {
          text: '\u00A0Undo',
          icon: 'arrow-undo-outline',
          role: 'cancel',
          handler: () => {
            this.db
              .addGoal({
                start_weight_kg: goal.startWeight,
                goal_weight_kg: goal.goalWeight,
                start_date: goal.startDate,
                goal_date: goal.goalDate,
                type: goal.type,
              })
              .pipe(take(1))
              .subscribe();
          },
        },
      ],
    });

    await toast.present();
  }

  // ── Piped Methods ───────────────────────────────────────────────────────

  goalStatus = (goal: Goal): 'upcoming' | 'active' | 'completed' | '' => {
    if (goal === this.db.activeGoal()) return 'active';

    const today = todayLocalMidnightDate().getTime();

    if (goal.startDateMs > today) return 'upcoming';
    else return 'completed';
  };
}
