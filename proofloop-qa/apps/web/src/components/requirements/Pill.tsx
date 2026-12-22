import type { ReactNode } from 'react';

/** Rounded label. `tone` is one of the class maps in styles.ts. */
export function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{children}</span>;
}
