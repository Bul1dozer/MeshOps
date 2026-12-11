import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Notice } from './primitives';

interface Props {
  children: ReactNode;
  /** When this value changes (e.g. the route), a previous error is cleared. */
  resetKey: string;
}
interface State {
  error: Error | null;
  key: string;
}

/**
 * Last line of defence. Malformed backend data is rejected by the bridge validators and shown
 * through the normal error states; this boundary exists so that an unforeseen rendering bug
 * still yields a labelled error with working navigation instead of a blank window.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[meshops] render error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Notice
        tone="danger"
        title="This page could not be displayed"
        role="alert"
        actions={
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
        }
      >
        An unexpected error occurred while drawing this page. The other sections are unaffected.
      </Notice>
    );
  }
}
