import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  Link,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { Aperture, HardDrive } from "lucide-react";
import css from "../style.css?url";
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => ({
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title: "Heirloom Studio" },
      ],
      links: [
        { rel: "icon", href: "/favicon.svg" },
        { rel: "stylesheet", href: css },
      ],
    }),
    component: () => (
      <html lang="es">
        <head>
          <HeadContent />
        </head>
        <body>
          <header>
            <div className="wrap bar">
              <Link className="brand" to="/">
                <Aperture size={33} strokeWidth={2.2} />
                Heirloom <i>Studio</i>
              </Link>
              <span className="local">
                <HardDrive size={16} /> Estudio local <em />
              </span>
            </div>
          </header>
          <main className="wrap">
            <Outlet />
          </main>
          <Scripts />
        </body>
      </html>
    ),
  },
);
