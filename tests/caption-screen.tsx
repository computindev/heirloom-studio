// Exercise the same player in Vite without modifying the shared test library.
import { createRoot } from "react-dom/client";
import { Screening } from "../src/screening";
import { captionProject } from "./caption-project";

export function mount(src: string) {
  const host = document.createElement("main");
  host.className = "wrap";
  document.body.append(host);
  const root = createRoot(host);
  const p = captionProject();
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
