import { convertFileSrc } from "@tauri-apps/api/core";

import { getSystemIcon } from "@/shared/services/api";

type Listener = () => void;

// Loads and caches macOS system icons (SF Symbols, Finder icons) per key for the native interface
// style. A key resolves once to an asset URL, or to null when the OS can't render it (the caller
// keeps its Font Awesome fallback). Listeners are per key (useSyncExternalStore in useSystemIcon),
// so a resolved icon re-renders only the components showing it. Each key is requested at a single
// size (symbols vs entry icons use distinct prefixes), so the size isn't part of the cache key.
export class SystemIconManager {
  private readonly sources = new Map<string, string | null>();
  private readonly inflight = new Set<string>();
  private readonly listeners = new Map<string, Set<Listener>>();

  get(key: string): string | null | undefined {
    return this.sources.get(key);
  }

  subscribe(key: string, listener: Listener): () => void {
    const set = this.listeners.get(key) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(key);
    };
  }

  load(key: string, size: number): void {
    if (this.sources.has(key) || this.inflight.has(key)) return;
    this.inflight.add(key);
    getSystemIcon(key, size)
      .then((path) => convertFileSrc(path))
      .catch(() => null)
      .then((src) => {
        this.inflight.delete(key);
        this.sources.set(key, src);
        this.listeners.get(key)?.forEach((listener) => listener());
      });
  }
}
