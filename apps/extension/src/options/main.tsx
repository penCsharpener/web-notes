import { createRoot } from "react-dom/client";
import { OptionsApp } from "./OptionsApp.tsx";
import "./options.css";

createRoot(document.getElementById("root") as HTMLElement).render(<OptionsApp />);
