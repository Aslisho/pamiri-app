import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installGlobalErrorHandlers } from "./lib/monitor";
import { installDomGuard } from "./lib/domGuard";
import { ErrorBoundary } from "./components/ErrorBoundary";

installGlobalErrorHandlers();
installDomGuard();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
