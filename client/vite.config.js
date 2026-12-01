import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the React app runs on http://localhost:5173 and the Express
// API on http://localhost:3000 (PORT in server/.env). Proxying /api through Vite makes the browser
// see a single origin, so session cookies just work and CORS never kicks in.
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: {
            "/api": {
                target: "http://localhost:3000",
                changeOrigin: true
            }
        }
    }
});
