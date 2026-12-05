import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerServiceWorker } from "./lib/push";

if (!window.location.hash) {
  window.location.hash = "#/";
}

// The service worker shows daily reminders
if (import.meta.env.PROD) window.addEventListener("load", () => { registerServiceWorker(); });

createRoot(document.getElementById("root")!).render(<App />);
