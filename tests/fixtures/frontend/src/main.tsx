import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "@/app/App";
import "@/app/app.css";
import { Providers } from "@/app/providers";
import { Account } from "@/features/orders/Account";
import "@/shared/api/session";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <Providers>
      <App />
      <Account />
    </Providers>
  </StrictMode>,
);
