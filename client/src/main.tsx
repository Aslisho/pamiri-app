import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installGlobalErrorHandlers } from "./lib/monitor";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { guardAgainstPageTranslation } from "./lib/translate-guard";

installGlobalErrorHandlers();
guardAgainstPageTranslation();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
