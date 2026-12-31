// Exercise the same player in Vite without modifying the shared test library.
import { createRoot } from "react-dom/client";
import { Screening } from "../src/screening";
import { captionProject } from "./caption-project";

export function mount(src: string, language?: "es" | "en") {
  const host = document.createElement("main");
  host.className = "wrap";
  document.body.append(host);
  const root = createRoot(host);
  const p = captionProject(
    language === "en"
      ? [
          { inFrame: 40, outFrame: 74, text: "How are you, Mum?" },
          { inFrame: 80, outFrame: 105, text: "Very well!" },
        ]
      : undefined,
  );
  if (language) p.speechLanguage = language;
  function render() {
    root.render(
      <div className="summary">
        <div className="stack">
          <Screening p={{ ...p }} src={src} native={false} />
        </div>
      </div>,
    );
  }
  render();
  return () => {
    p.revision++;
    render();
  };
}
