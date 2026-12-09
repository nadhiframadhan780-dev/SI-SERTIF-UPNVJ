/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

export interface ElectronPlatformBridge {
  isDesktopApp: boolean;
  platform: string;
  appVersion?: string;
  isFullscreen?: () => Promise<boolean>;
  toggleFullscreen?: () => Promise<boolean>;
  quitApp?: () => Promise<void>;
}

declare global {
  interface Window {
    electronPlatform?: ElectronPlatformBridge;
  }
}
