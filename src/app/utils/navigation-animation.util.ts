import { AnimationBuilder, createAnimation, iosTransitionAnimation } from '@ionic/angular';
import { getIonPageElement } from '@ionic/core';

export const navigationAnimation: AnimationBuilder = (baseEl, options) => {
  const transition = iosTransitionAnimation(baseEl, options);

  if (!options.leavingEl) {
    return transition;
  }

  const pageFade = createAnimation()
    .addElement(getIonPageElement(options.leavingEl))
    .fromTo('opacity', 1, 0)
    .fill('both');

  transition.addAnimation(pageFade);
  return transition;
};
