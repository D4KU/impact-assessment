import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

// In development the UI runs on :5173 and forwards /api to the API on :3001.
// In Docker, nginx serves the built files and does the same forwarding (apps/web/nginx.conf).
export default defineConfig({
  plugins: [react(), tailwind()],
  server: { port: 5173, proxy: { "/api": process.env.API_PROXY ?? "http://localhost:3001" } },
});
