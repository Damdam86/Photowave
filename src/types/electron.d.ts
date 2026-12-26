// Global Electron API type declarations (see preload.cjs for the channel allowlist)
declare global {
  interface Window {
    electronAPI?: {
      invoke: (channel: string, ...args: any[]) => Promise<any>;
      /** Returns a function that removes this listener. */
      on: (channel: string, callback: (...args: any[]) => void) => () => void;
      removeAllListeners: (channel: string) => void;
    };
  }
}

export {};
