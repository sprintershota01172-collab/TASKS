import { useSyncExternalStore } from 'react';

export interface Store<T> {
  get(): T;
  set(next: T | ((s: T) => T)): void;
  subscribe(fn: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let s = initial;
  const ls = new Set<() => void>();
  return {
    get: () => s,
    set(next) {
      const v = typeof next === 'function' ? (next as (s: T) => T)(s) : next;
      if (Object.is(v, s)) return;
      s = v;
      ls.forEach((f) => f());
    },
    subscribe(fn) { ls.add(fn); return () => ls.delete(fn); },
  };
}

export function useStore<T, R = T>(store: Store<T>, sel: (s: T) => R = (s) => s as unknown as R): R {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()), () => sel(store.get()));
}
