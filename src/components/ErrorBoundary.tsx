import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  public render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyDetail = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error && parsed.operationType) {
        friendlyDetail = `Database ${parsed.operationType} failed${parsed.path ? ` (${parsed.path})` : ''}: ${parsed.error}`;
      }
    } catch {
      // Non-JSON error message
    }

    return (
      <div className="min-h-screen flex items-center justify-center lux-canvas p-6">
        <div className="max-w-md w-full lux-card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="h-5 w-5 shrink-0 mt-0.5"
              style={{ color: 'var(--lux-danger)' }}
            />
            <div>
              <h1 className="font-display text-base font-semibold lux-text">
                Application Recovery
              </h1>
              <p className="text-sm lux-muted mt-1 break-words">
                {friendlyDetail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg lux-btn-primary text-sm font-semibold w-full"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Reload Workspace</span>
          </button>
        </div>
      </div>
    );
  }
}
