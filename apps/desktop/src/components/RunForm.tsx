import { Play } from 'lucide-react';
import { useId, useState } from 'react';
import type { DiagnosticProfile } from '../bridge';
import { PROFILE_LABEL, PROFILE_PLAIN } from '../labels';
import { useBackend } from '../state/backend';
import { useRuns, isActive } from '../state/runs';
import { useUi } from '../state/ui';
import { validateTarget } from '../validate';
import { ErrorNotice } from './AsyncView';
import { Notice } from './primitives';
import type { IpcError } from '../bridge';

interface Props {
  profiles: DiagnosticProfile[];
  /** Fixed profile (no radio group), used by Speed Lab tabs. */
  fixedProfile?: DiagnosticProfile;
  allowTarget?: boolean;
  submitLabel?: string;
}

/** Shown whenever the internet profile is selected. Does not claim details the backend omits. */
export function InternetDisclosure() {
  return (
    <Notice tone="warn" title="This test sends data outside your network">
      The internet profile contacts a remote measurement endpoint. The backend has not yet told
      MeshOps which endpoint will be used or how much data will be transferred, so neither can be
      shown here. Run it only if you are comfortable with that.
    </Notice>
  );
}

export function RunForm({
  profiles,
  fixedProfile,
  allowTarget = false,
  submitLabel = 'Run diagnostic',
}: Props) {
  const { mode } = useUi();
  const { bridge, source } = useBackend();
  const { start, runs } = useRuns();
  const id = useId();
  const [profile, setProfile] = useState<DiagnosticProfile>(fixedProfile ?? profiles[0] ?? 'quick');
  const [target, setTarget] = useState('');
  const [authorised, setAuthorised] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<IpcError | null>(null);

  const active = fixedProfile ?? profile;
  const targetError = allowTarget ? validateTarget(target) : null;
  const busy = runs.some((r) => isActive(r) && r.profile === active);
  const canRun = !!bridge && authorised && !targetError && !starting && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canRun) return;
    setStarting(true);
    setError(null);
    const trimmed = target.trim();
    const res = await start({ profile: active, target: trimmed || null, authorised });
    setStarting(false);
    if (!res.ok) setError(res.error);
  }

  const why = !bridge
    ? 'No backend is available.'
    : !authorised
      ? 'Confirm authorisation to continue.'
      : targetError
        ? 'Fix the target first.'
        : busy
          ? 'A run of this type is already in progress.'
          : '';

  return (
    <form onSubmit={submit} className="stack" aria-label="Run a diagnostic" data-source={source}>
      {!fixedProfile && (
        <fieldset>
          <legend>Profile</legend>
          <div className="stack">
            {profiles.map((p) => (
              <label key={p} className="check">
                <input
                  type="radio"
                  name={`${id}-profile`}
                  checked={profile === p}
                  onChange={() => setProfile(p)}
                />
                <span>
                  {PROFILE_LABEL[p]}
                  {mode === 'analyst' && <span className="mono muted"> ({p})</span>}
                  <span className="field__hint" style={{ display: 'block', fontWeight: 400 }}>
                    {PROFILE_PLAIN[p]}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {active === 'internet' && <InternetDisclosure />}

      {allowTarget && (
        <div className="field">
          <label htmlFor={`${id}-target`}>Target (optional)</label>
          <input
            id={`${id}-target`}
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            aria-invalid={targetError ? true : undefined}
            aria-describedby={`${id}-target-hint${targetError ? ` ${id}-target-err` : ''}`}
            placeholder="192.168.1.0/24"
          />
          <span id={`${id}-target-hint`} className="field__hint">
            Leave empty to test the active network. A target must be on your own private network.
            The backend checks this again and may refuse it.
          </span>
          {targetError && (
            <span id={`${id}-target-err`} className="field__error" role="alert">
              {targetError}
            </span>
          )}
        </div>
      )}

      <label className="check">
        <input
          type="checkbox"
          checked={authorised}
          onChange={(e) => setAuthorised(e.target.checked)}
        />
        <span>
          I own this network, or I have permission to test it.
          <span className="field__hint" style={{ display: 'block', fontWeight: 400 }}>
            Required. MeshOps only runs read-only checks and never tests networks you have not
            confirmed.
          </span>
        </span>
      </label>

      <div className="row">
        <button
          type="submit"
          className="btn"
          disabled={!canRun}
          aria-describedby={why ? `${id}-why` : undefined}
        >
          <Play size={16} aria-hidden="true" /> {starting ? 'Starting…' : submitLabel}
        </button>
        {why && (
          <span id={`${id}-why`} className="field__hint">
            {why}
          </span>
        )}
      </div>

      {error && <ErrorNotice error={error} />}
    </form>
  );
}
