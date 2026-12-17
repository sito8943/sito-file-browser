import { useSyncExternalStore } from "react";

// A place in one feature's markup that another feature draws into (through a portal), without
// either importing the other. The owner registers its element with `attach` (a callback ref); the
// guest reads it with `useNode` (null while the owner is not mounted) and portals its content there.
export const createSlot = () => {
  let node: HTMLElement | null = null;
  const listeners = new Set<() => void>();

  const attach = (next: HTMLElement | null) => {
    if (next === node) return;
    node = next;
    listeners.forEach((listener) => listener());
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const useNode = () => useSyncExternalStore(subscribe, () => node);

  return { attach, useNode };
};
