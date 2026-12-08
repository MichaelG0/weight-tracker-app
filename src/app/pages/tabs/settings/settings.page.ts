import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import * as Sentry from '@sentry/capacitor';
import {
  isCrashReportingEnabled,
  isUsageMetricsEnabled,
  setCrashReportingEnabled,
  setUsageMetricsEnabled,
} from 'src/app/utils/telemetry-consent.util';
import {
  IonToggle,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonList,
  IonItem,
  IonLabel,
  IonIcon,
  IonModal,
  IonDatetime,
  IonChip,
  IonButton,
  IonButtons,
  IonBackButton,
  IonRouterLink,
  IonSegment,
  IonSegmentButton,
  AlertController,
  ModalController,
  ToastController,
} from '@ionic/angular';
import { CssThemeService, ThemePreference } from '../../../services/ui/css-theme.service';
import { DatabaseService } from '../../../services/db/database.service';
import { ActivityLevel } from '../../../models/domain/activity-level.model';
import { Experience } from '../../../models/domain/experience.model';
import { UserSettings } from '../../../models/domain/user-settings.model';
import { WeightUnit } from '../../../models/domain/weight-unit.model';
import { HeightUnit } from '../../../models/domain/height-unit.model';
import { addIcons } from 'ionicons';
import {
  personOutline,
  moonOutline,
  maleFemaleOutline,
  calendarOutline,
  resizeOutline,
  saveOutline,
  checkmarkCircleOutline,
  barbellOutline,
  walkOutline,
  fitnessOutline,
  informationCircleOutline,
  swapVerticalOutline,
  downloadOutline,
  cloudUploadOutline,
  trashOutline,
  sunnyOutline,
  phonePortraitOutline,
  shieldCheckmarkOutline,
  bugOutline,
  statsChartOutline,
} from 'ionicons/icons';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { GlassHeaderBackdropDirective } from 'src/app/directives/glass-header-backdrop.directive';
import { take } from 'rxjs/operators';
import { FormatHeightPipe } from '../../../pipes/format-height.pipe';
import { HeightPickerModalComponent } from 'src/app/components/height-picker-modal/height-picker-modal.component';
import { toDateKey, todayLocalMidnightString } from 'src/app/utils/date-converter.util';
import { weightLogsToCsv } from 'src/app/utils/weight-log-csv.util';
import { ProfileInfoModalComponent, ProfileInfoTopic } from 'src/app/components/profile-info-modal/profile-info-modal.component';
import { DeleteWeightLogsModalComponent } from 'src/app/components/delete-weight-logs-modal/delete-weight-logs-modal.component';
import { FormatDatePipe } from '../../../pipes/format-date.pipe';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-settings',
  templateUrl: 'settings.page.html',
  styleUrls: ['settings.page.scss'],
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonLabel,
    IonSegment,
    IonSegmentButton,
    IonToggle,
    IonIcon,
    IonModal,
    IonDatetime,
    IonChip,
    IonButton,
    IonButtons,
    IonBackButton,
    GlassHeaderBackdropDirective,
    FormatDatePipe,
    FormatHeightPipe,
    RouterLink,
    IonRouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsPage {
  private themeService = inject(CssThemeService);
  private db = inject(DatabaseService);
  private modalCtrl = inject(ModalController);
  private alertCtrl = inject(AlertController);
  private toastCtrl = inject(ToastController);

  readonly themePreference = this.themeService.themePreference;
  readonly settings = this.db.settings;
  readonly crashReports = signal(isCrashReportingEnabled());
  readonly usageMetrics = signal(isUsageMetricsEnabled());
  readonly activityLevels: ActivityLevel[] = ['Sedentary', 'Lightly Active', 'Moderately Active', 'Very Active', 'Extra Active'];
  readonly experienceLevels: Experience[] = ['Beginner', 'Intermediate', 'Advanced'];
  readonly maxBirthDate = todayLocalMidnightString();

  constructor() {
    addIcons({
      personOutline,
      moonOutline,
      maleFemaleOutline,
      calendarOutline,
      resizeOutline,
      saveOutline,
      checkmarkCircleOutline,
      barbellOutline,
      walkOutline,
      fitnessOutline,
      informationCircleOutline,
      swapVerticalOutline,
      downloadOutline,
      cloudUploadOutline,
      trashOutline,
      sunnyOutline,
      phonePortraitOutline,
      shieldCheckmarkOutline,
      bugOutline,
      statsChartOutline,
    });
  }

  onThemeChange(event: CustomEvent): void {
    this.themeService.setThemePreference(event.detail.value as ThemePreference);
  }

  private saveSettings(patch: Partial<UserSettings>): void {
    const s = { ...this.settings(), ...patch };
    this.db
      .saveSettings({
        name: s.name || undefined,
        birth_date: s.birthDate || undefined,
        gender: s.gender || undefined,
        height_cm: s.heightCm || undefined,
        weight_unit: s.weightUnit,
        height_unit: s.heightUnit,
        activity_level: s.activityLevel || undefined,
        experience: s.experience || undefined,
      })
      .pipe(take(1))
      .subscribe();
  }

  onBirthDateChange(event: CustomEvent): void {
    const value = event.detail.value;
    this.saveSettings({ birthDate: typeof value === 'string' ? value.substring(0, 10) : '' });
  }

  onCrashReportsChange(event: CustomEvent): void {
    const enabled = !!event.detail.checked;

    if (enabled === this.crashReports()) return;

    this.crashReports.set(enabled);
    setCrashReportingEnabled(enabled);

    if (!enabled) {
      void Sentry.close();
    }
  }

  onUsageMetricsChange(event: CustomEvent): void {
    const enabled = !!event.detail.checked;
    this.usageMetrics.set(enabled);
    setUsageMetricsEnabled(enabled);
  }

  async editName(): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Name',
      inputs: [{ name: 'name', type: 'text', placeholder: 'Enter your name', value: this.settings()?.name ?? '' }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Done',
          handler: (data: { name?: string }) => {
            this.saveSettings({ name: (data.name ?? '').trim() });
          },
        },
      ],
    });
    await alert.present();
  }

  async openHeightPicker(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: HeightPickerModalComponent,
      componentProps: { value: this.settings()?.heightCm ?? null, unit: this.settings()?.heightUnit ?? 'cm' },
      cssClass: 'alert-modal',
    });
    await modal.present();

    const { data, role } = await modal.onDidDismiss<number | null>();
    if (role !== 'confirm' || data == null) return;

    this.saveSettings({ heightCm: data });
  }

  setGender(value: string): void {
    this.saveSettings({ gender: value });
  }

  setWeightUnit(value: WeightUnit): void {
    this.saveSettings({ weightUnit: value });
  }

  setHeightUnit(value: HeightUnit): void {
    this.saveSettings({ heightUnit: value });
  }

  setActivityLevel(value: ActivityLevel): void {
    this.saveSettings({ activityLevel: this.settings()?.activityLevel === value ? undefined : value });
  }

  setExperience(value: Experience): void {
    this.saveSettings({ experience: this.settings()?.experience === value ? undefined : value });
  }

  async showInfo(topic: ProfileInfoTopic): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: ProfileInfoModalComponent,
      componentProps: { topic },
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });
    await modal.present();
  }

  async exportWeightLogs(): Promise<void> {
    const entries = this.db.entries();
    if (!entries.length) {
      this.showToast('No weight logs to export');
      return;
    }

    const csv = weightLogsToCsv(entries, this.db.weightUnit());
    const fileName = `weight-logs-${toDateKey(new Date())}.csv`;

    if (!Capacitor.isNativePlatform()) {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url));
      return;
    }

    try {
      const { uri } = await Filesystem.writeFile({
        path: fileName,
        data: csv,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({ title: fileName, files: [uri], dialogTitle: 'Export weight logs' });
    } catch {
      this.showToast('Could not export weight logs');
    }
  }

  async openDeleteWeightLogs(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: DeleteWeightLogsModalComponent,
      breakpoints: [0, 0.85, 1],
      initialBreakpoint: 0.85,
      handleBehavior: 'cycle',
    });
    await modal.present();

    const { data, role } = await modal.onDidDismiss<number>();
    if (role !== 'deleted' || data == null) return;
    this.showToast(`${data} weight ${data === 1 ? 'log' : 'logs'} deleted`);
  }

  private async showToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 3000, position: 'bottom', swipeGesture: 'vertical' });
    await toast.present();
  }
}
