import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportClientError, isStaleChunkError, recoverFromStaleVersion, hardRefresh } from "@/lib/monitor";
import { tr } from "@/lib/translations";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * If any screen crashes, show a calm message with a reload button instead of
 * a blank white page, and send the error to the owner.
 * Uses plain text (not the language context) so it still works when the
 * crash comes from the app's own providers.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // A new version was deployed while this tab was open: just load it
    if (isStaleChunkError(error) && recoverFromStaleVersion()) return;
    reportClientError(error.message, `${error.stack || ""}\n\nComponent:${info.componentStack || ""}`);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center px-6 bg-background text-foreground" role="alert">
        <div className="max-w-sm text-center space-y-4">
          <div className="text-4xl" aria-hidden="true">🏔️</div>
          <h1 className="text-lg font-bold">{tr("Что-то пошло не так", "Something went wrong")}</h1>
          <p className="text-sm text-muted-foreground">
            {tr("Мы уже получили отчёт об ошибке и скоро её исправим. Ваш прогресс сохранён.", "We've got the error report and will fix it soon. Your progress is saved.")}
          </p>
          <p className="text-sm text-muted-foreground">Чизе нодуруст шуд. Прогресси шумо нигоҳ дошта шуд.</p>
          <button
            type="button"
            className="w-full h-11 rounded-lg bg-primary text-primary-foreground font-semibold"
            onClick={() => {
              window.location.hash = "#/";
              // Not a plain reload: a phone stuck on an old saved version
              // would just get the same broken version again
              hardRefresh();
            }}
            data-testid="button-error-reload"
          >
            {tr("Обновить / Аз нав", "Reload / Аз нав")}
          </button>
        </div>
      </div>
    );
  }
}
