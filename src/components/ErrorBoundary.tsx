import React from 'react';
import { Button } from './ui';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Changing it (for example to another page) shows the content again. */
  resetKey?: string;
}

/** Shows a message with a way out when a screen fails, instead of leaving the whole window empty. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  componentDidCatch(error: Error) {
    console.error('Screen failed:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="max-w-md mx-auto mt-24 px-4 text-center text-fg">
        <h2 className="text-lg font-semibold">This page could not be shown</h2>
        <p className="mt-1 text-sm text-fg-muted">Everything already saved is safe. Reload the page to continue.</p>
        <Button variant="primary" className="mt-4" onClick={() => window.location.reload()}>
          Reload Page
        </Button>
      </div>
    );
  }
}
