import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const agent = (navigator.userAgent || "") + " " + (navigator.platform || "");
document.documentElement.dataset.platform = /Mac/i.test(agent)
  ? "mac"
  : /Win/i.test(agent)
    ? "win"
    : "linux";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
