import type { GenomeXtractAPI } from '../../electron/preload';

declare global {
  interface Window {
    genomeXtract: GenomeXtractAPI;
  }
}

export {};

