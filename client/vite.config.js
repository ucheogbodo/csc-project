import { defineConfig } from "vite";

// Vite compiles JSX itself with its built-in esbuild ("automatic" = no need
// to import React in every file). No React plugin, which keeps node_modules
// small (it pulls in Babel). Trade-off: saving a file reloads the page
// instead of hot-swapping the component.
//
// In development the React app runs on http://localhost:5173 and the Express
// API on http://localhost:3000 (PORT in server/.env). Forwarding /api through
// Vite gives the browser one origin, so session cookies just work.
export default defineConfig({
    esbuild: { jsx: "automatic" },
    server: {
        port: 5173,
        proxy: { "/api": { target: "http://localhost:3000", changeOrigin: true } }
    },
    build: {
        rollupOptions: {
            // React Router ships a harmless "use client" directive; hide that warning.
            onwarn(warning, warn) {
                if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
            }
        }
    }
});
