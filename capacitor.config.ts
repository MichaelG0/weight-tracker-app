import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.michaelguarino.weightphase',
  appName: 'WeightPhase',
  webDir: 'www',
  plugins: {
    SystemBars: {
      // index.html uses viewport-fit=cover; declaring it up front stops the WebView from being
      // padded by the status bar until the page commits.
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
