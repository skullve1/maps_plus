import type { Metadata } from "next";
import { QueryProvider } from "@/components/query-provider";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Map of Memories",
  description: "A little map for all the places that stayed with you."
};

// Runs before first paint so the map workspace never flashes the wrong theme. It reads the same
// persisted preference as src/store/ui.ts ("map-of-memories-player" → state.mapTheme). Other pages
// still follow the OS setting, so this only applies on "/".
const themeBootstrap = `(function(){try{if(location.pathname!=="/")return;var s=(JSON.parse(localStorage.getItem("map-of-memories-player")||"{}").state)||{};var t=s.mapTheme;if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
