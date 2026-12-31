import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [tanstackStart(), react(), tailwind()],
  server: {
    watch: { ignored: [process.cwd() + "/workspace/**", "**/imports/**"] },
    fs: {
      deny: [
        "**/.env*",
        "**/client_secret*.json",
        "**/private-years.sqlite*",
        process.cwd() + "/workspace/**",
        "**/imports/**",
        "**/.git/**",
      ],
    },
  },
});
