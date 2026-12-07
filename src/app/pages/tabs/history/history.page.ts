import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  InfiniteScrollCustomEvent,
  IonContent,
  IonIcon,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonItem,
  IonItemOption,
  IonItemOptions,
  IonItemSliding,
  IonList,
  ModalController,
  ToastController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { addOutline, analyticsOutline, create, trashOutline, documentTextOutline, arrowUndoOutline } from 'ionicons/icons';
import { take } from 'rxjs';
import { DatabaseService } from 'src/app/services/db/database.service';
import { WeightEntry } from 'src/app/models/domain/weight-entry.model';
import { LogWeightModalComponent } from 'src/app/components/log-weight-modal/log-weight-modal.component';
import { AppHeaderComponent } from 'src/app/components/app-header/app-header.component';
import { EmptyStateComponent } from 'src/app/components/empty-state/empty-state.component';
import { DeckCardOptionsDirective } from 'src/app/directives/deck-card-options.directive';
import { SwipeExpandHapticDirective } from 'src/app/directives/swipe-expand-haptic.directive';
import { FormatDatePipe } from '../../../pipes/format-date.pipe';
import { FormatWeightPipe } from '../../../pipes/format-weight.pipe';
import { FormatWeightPartsPipe } from '../../../pipes/format-weight-parts.pipe';

const LIST_PAGE_SIZE = 50;

interface HistoryEntry extends WeightEntry {
  weightChangeKg: number | null;
}

interface HistoryMonthSection {
  key: string;
  label: string;
  entries: HistoryEntry[];
}

@Component({
  selector: 'app-history',
  templateUrl: 'history.page.html',
  styleUrls: ['history.page.scss'],
  imports: [
    CommonModule,
    IonContent,
    IonList,
    IonItem,
    IonItemSliding,
    IonItemOption,
    IonItemOptions,
    IonIcon,
    IonInfiniteScroll,
    IonInfiniteScrollContent,
    AppHeaderComponent,
    EmptyStateComponent,
    DeckCardOptionsDirective,
    SwipeExpandHapticDirective,
    FormatDatePipe,
    FormatWeightPipe,
    FormatWeightPartsPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HistoryPage {
  private readonly db = inject(DatabaseService);
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  readonly listVisibleCount = signal(LIST_PAGE_SIZE);
  readonly weightUnit = this.db.weightUnit;

  readonly listEntries = computed<HistoryEntry[]>(() => {
    const desc = [...this.db.entries()].reverse();
    return desc.map((entry, index) => {
      const olderEntry = desc[index + 1];
      return {
        ...entry,
        weightChangeKg: olderEntry ? entry.weight - olderEntry.weight : null,
      };
    });
  });

  readonly visibleListEntries = computed(() => this.listEntries().slice(0, this.listVisibleCount()));
  readonly hasMoreListEntries = computed(() => this.visibleListEntries().length < this.listEntries().length);

  // Entries are newest-first, so consecutive entries of the same month form one section.
  readonly visibleMonthSections = computed<HistoryMonthSection[]>(() => {
    const sections: HistoryMonthSection[] = [];
    for (const entry of this.visibleListEntries()) {
      const date = new Date(entry.date);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      let section = sections[sections.length - 1];
      if (!section || section.key !== key) {
        section = {
          key,
          label: date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
          entries: [],
        };
        sections.push(section);
      }
      section.entries.push(entry);
    }
    return sections;
  });

  constructor() {
    addIcons({ addOutline, analyticsOutline, create, trashOutline, documentTextOutline, arrowUndoOutline });
  }

  onInfiniteScroll(event: InfiniteScrollCustomEvent): void {
    this.listVisibleCount.update(count => count + LIST_PAGE_SIZE);
    event.target.complete();
  }

  async openLogWeight(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: LogWeightModalComponent,
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });

    await modal.present();
  }

  async onEdit(entry: HistoryEntry): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: LogWeightModalComponent,
      componentProps: {
        formData: {
          existingEntryId: entry.id,
          weight: entry.weight,
          selectedDate: entry.date,
          notes: entry.notes ?? '',
        },
      },
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });

    await modal.present();
  }

  async onDelete(entry: HistoryEntry): Promise<void> {
    // 1. Delete immediately
    this.db.deleteEntry(entry.id).pipe(take(1)).subscribe();

    // 2. Show toast with undo button
    const toast = await this.toastCtrl.create({
      message: 'Weight entry deleted',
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
              .addEntry({
                weight_kg: entry.weight,
                logged_at: String(entry.date),
                notes: entry.notes,
              })
              .pipe(take(1))
              .subscribe();
          },
        },
      ],
    });

    await toast.present();
  }
}
