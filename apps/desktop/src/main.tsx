import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
// Polices du design (embarquées : la CSP n'autorise aucune police externe).
import "@fontsource/instrument-sans/latin-400.css";
import "@fontsource/instrument-sans/latin-500.css";
import "@fontsource/instrument-sans/latin-600.css";
import "@fontsource/mulish/latin-600.css";
import "@fontsource/mulish/latin-700.css";
import "@fontsource/spline-sans-mono/latin-400.css";
import "@fontsource/spline-sans-mono/latin-500.css";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
