import { Component, type ErrorInfo, type ReactNode } from 'react';
import { DiagnosticsContext } from './diagnostics';
interface ErrorBoundaryProps {
  children: ReactNode;
  renderError?: (error: Error, retry: () => void) => ReactNode;
}

export class RuntimeErrorBoundary extends Component<ErrorBoundaryProps, { error: Error | null }> {
  static contextType = DiagnosticsContext;
  declare context: React.ContextType<typeof DiagnosticsContext>;
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Origamix page render failed', error, info.componentStack);
    this.context?.set(this, { code: 'RENDER_ERROR', stage: 'render', safeMessage: '页面渲染失败' });
  }

  componentWillUnmount(): void {
    this.context?.set(this, null);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const retry = (): void => {
      this.context?.set(this, null);
      this.setState({ error: null });
    };
    return (
      this.props.renderError?.(this.state.error, retry) ?? (
        <main role='alert'>页面渲染失败：{this.state.error.message}</main>
      )
    );
  }
}
