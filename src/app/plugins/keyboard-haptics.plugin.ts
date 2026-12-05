import { Capacitor, registerPlugin } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';

interface KeyboardHapticsPlugin {
  scrollTick(): Promise<void>;
}

const KeyboardHapticsNative = registerPlugin<KeyboardHapticsPlugin>('KeyboardHaptics');

/** Plays the native Android scroll tick, or the iOS selection tick on other platforms. */
export function playScrollTick(): void {
  if (Capacitor.getPlatform() === 'android') {
    void KeyboardHapticsNative.scrollTick();
    return;
  }
  void Haptics.selectionChanged();
}
