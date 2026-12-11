import { useEffect, useState, type ReactNode } from 'react';
import type { PermissionState } from '../bridge';
import { PERMISSION_LABEL, PERMISSION_TONE } from '../labels';
import { useBackend } from '../state/backend';
import { useUi } from '../state/ui';
import { StatusPill } from './primitives';

/** Guided mode: local, readable time. Analyst mode: the exact RFC 3339 string as received. */
export function Time({ value }: { value: string }) {
  const { mode } = useUi();
  const d = new Date(value);
  const valid = !Number.isNaN(d.getTime());
  return (
    <time
      dateTime={value}
      title={mode === 'guided' ? value : valid ? d.toLocaleString() : undefined}
      className={mode === 'analyst' ? 'mono' : ''}
    >
      {mode === 'analyst' || !valid ? value : d.toLocaleString()}
    </time>
  );
}

export const orDash = (v: ReactNode | null | undefined) =>
  v === null || v === undefined || v === '' ? (
    <span className="not-provided">Not reported</span>
  ) : (
    v
  );

/** Permission pill that follows `network://permission-changed` while mounted. */
export function PermissionStatus({ initial }: { initial: PermissionState }) {
  const { bridge, source } = useBackend();
  const [live, setLive] = useState<{ source: string; state: PermissionState } | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let off: (() => void) | undefined;
    let alive = true;
    void bridge
      .onPermissionChanged((p) => {
        if (p.permission === 'local_network') setLive({ source, state: p.state });
      })
      .then((u) => {
        if (alive) off = u;
        else u();
      });
    return () => {
      alive = false;
      off?.();
    };
  }, [bridge, source]);
  const state = live && live.source === source ? live.state : initial;
  return <StatusPill tone={PERMISSION_TONE[state]}>{PERMISSION_LABEL[state]}</StatusPill>;
}
