'use client';
/**
 * Demonstration sessions live only in this browser tab (sessionStorage).
 * They are not critical simulation state: nothing is assessed or saved to an
 * account, and closing the tab discards them. Signed-in runs are always
 * persisted on the server.
 */
import type { DemoSession } from './adapters';

const KEY = (scenario: string) => `praxis-demo:${scenario}`;

export function saveDemo(d: DemoSession) {
  try {
    sessionStorage.setItem(KEY(d.scenarioKey), JSON.stringify(d));
  } catch {
    // Storage full or unavailable: the demonstration still works in memory.
  }
}

export function loadDemo(scenario: string): DemoSession | null {
  try {
    const raw = sessionStorage.getItem(KEY(scenario));
    return raw ? (JSON.parse(raw) as DemoSession) : null;
  } catch {
    return null;
  }
}

export function clearDemo(scenario: string) {
  try {
    sessionStorage.removeItem(KEY(scenario));
  } catch {
    /* ignore */
  }
}
