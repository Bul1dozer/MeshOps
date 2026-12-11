import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Info,
  Radio,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Provenance } from '../bridge';

export type Tone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info' | 'demo';

const TONE_ICON: Record<Tone, LucideIcon> = {
  neutral: Info,
  ok: CheckCircle2,
  warn: AlertTriangle,
  danger: AlertTriangle,
  info: Info,
  demo: FlaskConical,
};

/** Status chip: always icon + text, never colour alone. */
export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  const Icon = TONE_ICON[tone];
  return (
    <span className={`pill pill--${tone}`}>
      <Icon size={14} aria-hidden="true" />
      {children}
    </span>
  );
}

/** Makes the origin of a payload unmistakable. Demo is purple + flask; live is green + radio. */
export function DataBadge({ provenance }: { provenance: Provenance }) {
  return provenance === 'demo' ? (
    <span className="pill pill--demo" data-testid="badge-demo">
      <FlaskConical size={14} aria-hidden="true" />
      Demo data
    </span>
  ) : (
    <span className="pill pill--ok" data-testid="badge-live">
      <Radio size={14} aria-hidden="true" />
      Live
    </span>
  );
}

export function Card({
  title,
  headingLevel: H = 'h2',
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  headingLevel?: 'h2' | 'h3';
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card__head">
          {title && <H>{title}</H>}
          {actions && <div className="card__actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1 id="page-title" tabIndex={-1}>
          {title}
        </h1>
        {description && <p className="muted">{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </div>
  );
}

export function Notice({
  tone = 'info',
  title,
  children,
  actions,
  role,
}: {
  tone?: Tone;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  role?: 'status' | 'alert';
}) {
  const Icon = TONE_ICON[tone];
  return (
    <div className={`notice notice--${tone}`} role={role}>
      <Icon size={20} aria-hidden="true" className="notice__icon" />
      <div className="notice__body">
        <strong>{title}</strong>
        {children && <div>{children}</div>}
        {actions && <div className="notice__actions">{actions}</div>}
      </div>
    </div>
  );
}

/** Labelled "not provided" placeholder, used wherever the contract has no value to show. */
export function NotProvided({ what }: { what: string }) {
  return (
    <span className="not-provided" title={`${what} is not provided by the backend (IPC v1).`}>
      Not provided
      <span className="visually-hidden"> — {what} is not provided by the backend (IPC v1)</span>
    </span>
  );
}
