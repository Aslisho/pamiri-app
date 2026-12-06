import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installGlobalErrorHandlers } from "./lib/monitor";
import { registerOfflineSupport } from "./lib/push";
import { ErrorBoundary } from "./components/ErrorBoundary";

installGlobalErrorHandlers();
registerOfflineSupport();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
