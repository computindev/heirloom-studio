import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [tanstackStart(), react(), tailwind()],
  // Discover the on-demand music worker before the first edit. Late dependency
  // optimization would reload Studio and discard the current comparison.
  optimizeDeps: { include: ["walzerjs"] },
  server: {
    watch: { ignored: [process.cwd() + "/workspace/**", "**/imports/**"] },
    fs: {
      deny: [
        "**/.env*",
        "**/client_secret*.json",
        "**/private-years.sqlite*",
        "**/private-pairs.sqlite*",
        "**/.heirloom-family-local",
        process.cwd() + "/workspace/**",
        "**/imports/**",
        "**/.git/**",
      ],
    },
  },
});
