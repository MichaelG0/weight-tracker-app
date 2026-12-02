import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonButton, ModalController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { pulseOutline, analyticsOutline, flagOutline, listOutline, addOutline } from 'ionicons/icons';
import { LogWeightModalComponent } from 'src/app/components/log-weight-modal/log-weight-modal.component';

@Component({
  selector: 'app-tabs',
  templateUrl: 'tabs.page.html',
  styleUrls: ['tabs.page.scss'],
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabsPage {
  private readonly modalCtrl = inject(ModalController);

  constructor() {
    addIcons({ pulseOutline, analyticsOutline, flagOutline, listOutline, addOutline });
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
}
