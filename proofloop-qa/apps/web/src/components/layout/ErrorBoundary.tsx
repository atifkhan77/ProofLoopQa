import { Component, type ErrorInfo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryProps {
  /** The error is cleared when this changes, e.g. on navigation to another page. */
  resetKey?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  resetKey?: string;
}

/** Keeps a failing page (render error, or a chunk that no longer exists after a deployment) from blanking the app. */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { hasError: false, resetKey: props.resetKey };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page failed to render:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div role="alert" className="flex min-h-96 flex-col items-center justify-center gap-4 text-center">
        <TriangleAlert className="h-10 w-10 text-destructive" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-foreground">This page could not be displayed</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Something went wrong while showing this page. The rest of the app still works. Reload to try again.
        </p>
        <Button onClick={() => window.location.reload()}>Reload page</Button>
      </div>
    );
  }
}
