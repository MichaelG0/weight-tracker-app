import { AnimationBuilder, createAnimation, iosTransitionAnimation } from '@ionic/angular';
import { getIonPageElement, mdTransitionAnimation } from '@ionic/core';

// prettier-ignore
export const navigationAnimation: AnimationBuilder = (baseEl, options) => {
  const transition =
    options.mode === 'ios' ? iosTransitionAnimation(baseEl, options) : mdTransitionAnimation(baseEl, options);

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
