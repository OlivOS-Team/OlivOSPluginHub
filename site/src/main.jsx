import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { MarketNetworkProvider } from "./lib/MarketNetworkContext.jsx";
import { initTheme } from "./lib/theme.js";
import { registerServiceWorker } from "./lib/pwa.js";
import "./styles/market.css";

initTheme();
registerServiceWorker();

const rootEl = document.getElementById("root");
createRoot(rootEl).render(
  <React.StrictMode>
    <MarketNetworkProvider>
      <App />
    </MarketNetworkProvider>
  </React.StrictMode>
);
