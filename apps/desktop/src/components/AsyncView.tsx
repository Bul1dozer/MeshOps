import { FlaskConical, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { IpcError, Provenance } from '../bridge';
import { useBackend } from '../state/backend';
import type { CommandState } from '../state/useCommand';
import { DataBadge, Notice } from './primitives';

/** Opt-in prompt shown in a plain browser when there is no backend. */
export function BackendUnavailable() {
  const { demoAllowed, setDemoEnabled } = useBackend();
  return (
    <Notice tone="info" title="Desktop backend not detected">
      <p>
        MeshOps reads live results through its desktop application. This page is running in a
        regular browser, so there is nothing to read yet.
      </p>
      {demoAllowed && (
        <p className="muted">
          You can preview the interface with synthetic demo data. It is clearly labelled and does
          not describe your network.
        </p>
      )}
      {demoAllowed && (
        <button type="button" className="btn" onClick={() => setDemoEnabled(true)}>
          <FlaskConical size={16} aria-hidden="true" /> Preview with demo data
        </button>
      )}
    </Notice>
  );
}

export function ErrorNotice({ error, onRetry }: { error: IpcError; onRetry?: () => void }) {
  const retry = onRetry && error.code !== 'unsupported_platform' && (
    <button type="button" className="btn btn--secondary" onClick={onRetry}>
      Retry
    </button>
  );
  switch (error.code) {
    case 'not_available':
      return (
        <Notice tone="neutral" title="Not available yet" role="status" actions={retry}>
          {error.message} This capability has not been implemented in the backend. No data is shown
          rather than guessing.
        </Notice>
      );
    case 'permission_denied':
      return (
        <Notice
          tone="warn"
          title="Permission needed"
          role="alert"
          actions={
            <>
              {retry}
              <Link className="btn btn--secondary" to="/settings">
                Open Settings and permissions
              </Link>
            </>
          }
        >
          {error.message}
        </Notice>
      );
    case 'unsupported_platform':
      return (
        <Notice tone="neutral" title="Not supported on this platform" role="status">
          {error.message}
        </Notice>
      );
    case 'invalid_scope':
      return (
        <Notice tone="warn" title="That target was rejected" role="alert" actions={retry}>
          {error.message} Targets must be inside an explicitly authorised local network scope.
        </Notice>
      );
    case 'cancelled':
      return (
        <Notice tone="neutral" title="Cancelled" role="status">
          {error.message}
        </Notice>
      );
    default:
      return (
        <Notice tone="danger" title="Something went wrong" role="alert" actions={retry}>
          {error.message}
          {error.retryable ? ' This may be temporary.' : ''}
          <span className="muted mono"> (code: {error.code})</span>
        </Notice>
      );
  }
}

/** Marks everything inside as synthetic. */
export function DemoFrame({ children }: { children: ReactNode }) {
  return (
    <div className="demo-frame">
      <div className="demo-frame__label">
        <DataBadge provenance="demo" />
        <span className="muted">Synthetic values for interface preview. Not measured.</span>
      </div>
      {children}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <Loader2 size={18} className="spin" aria-hidden="true" /> {label}
    </div>
  );
}

interface AsyncViewProps<T> {
  state: CommandState<T>;
  onRetry?: () => void;
  /** Return true when a successful payload contains nothing to show. */
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loadingLabel?: string;
  children: (data: T, provenance: Provenance) => ReactNode;
}

/**
 * The one place that turns a command state into UI: loading, backend-unavailable, every error
 * code, empty, and success. Demo payloads are always wrapped in a labelled DemoFrame.
 */
export function AsyncView<T>({
  state,
  onRetry,
  isEmpty,
  empty,
  loadingLabel,
  children,
}: AsyncViewProps<T>) {
  if (state.status === 'loading') return <Loading label={loadingLabel} />;
  if (state.status === 'blocked') return <BackendUnavailable />;
  const { result } = state;
  if (!result.ok) return <ErrorNotice error={result.error} onRetry={onRetry} />;
  const body = isEmpty?.(result.data) && empty ? empty : children(result.data, result.provenance);
  return result.provenance === 'demo' ? <DemoFrame>{body}</DemoFrame> : <>{body}</>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <strong>{title}</strong>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}
