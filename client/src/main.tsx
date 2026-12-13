import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installGlobalErrorHandlers } from "./lib/monitor";
import { installDomGuard } from "./lib/domGuard";
import { startAppUpdates } from "./lib/appUpdate";
import { ErrorBoundary } from "./components/ErrorBoundary";
// Listen for the browser's "can install" signal from the very first moment
import "./lib/install";

installGlobalErrorHandlers();
installDomGuard();
// Keep the home-screen app on the newest version
startAppUpdates();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
