import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonButton, IonButtons, IonHeader, IonIcon, IonTitle, IonToolbar } from '@ionic/angular';
import { RouterLink } from '@angular/router';
import { addIcons } from 'ionicons';
import { personCircleOutline } from 'ionicons/icons';
import { GlassHeaderBackdropDirective } from 'src/app/directives/glass-header-backdrop.directive';

@Component({
  selector: 'app-header',
  templateUrl: 'app-header.component.html',
  styleUrls: ['app-header.component.scss'],
  imports: [IonButton, IonButtons, IonHeader, IonIcon, IonTitle, IonToolbar, RouterLink, GlassHeaderBackdropDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppHeaderComponent {
  readonly title = input.required<string>();

  constructor() {
    addIcons({ personCircleOutline });
  }
}
