import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installGlobalErrorHandlers } from "./lib/monitor";
import { ErrorBoundary } from "./components/ErrorBoundary";
// Listen for the browser's "can install" signal from the very first moment
import "./lib/install";

installGlobalErrorHandlers();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
