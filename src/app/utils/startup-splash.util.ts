import { ApplicationRef } from '@angular/core';

const SPLASH_ID = 'startup-splash';
const FALLBACK_REMOVE_MS = 600;

/** Resolves after the browser has painted the next two frames. */
export const afterPaint = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

/** Fades out the startup splash once Angular is stable and the first frame is painted. */
export const hideStartupSplash = async (appRef: ApplicationRef): Promise<void> => {
  await appRef.whenStable();
  await afterPaint();

  const splash = document.getElementById(SPLASH_ID);
  if (!splash) return;

  const removeSplash = () => splash.remove();
  splash.addEventListener('transitionend', removeSplash, { once: true });
  splash.classList.add('hide');
  // Fallback in case transitionend never fires (e.g. reduced-motion or hidden tab).
  window.setTimeout(removeSplash, FALLBACK_REMOVE_MS);
};
