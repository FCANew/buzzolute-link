import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.buzzolute.link',
  appName: 'BuzzoluteLink',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // A real-looking hostname so YouTube embeds receive a valid Referer/origin.
    hostname: 'app.buzzolutelink.com',
  },
  android: {
    backgroundColor: '#f2f2f7',
  },
  plugins: {
    CapacitorHttp: { enabled: true },
    SystemBars: { insetsHandling: 'css', style: 'DEFAULT' },
    // Free self-hosted over-the-air updates: the app itself decides when to download (see src/lib/ota.ts).
    CapacitorUpdater: { autoUpdate: false, statsUrl: '', appReadyTimeout: 15000 },
  },
}

export default config
