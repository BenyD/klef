import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// The stages import the app's own tokens.css and marketing.css from the repo.
const repo = fileURLToPath(new URL("../..", import.meta.url));
export default defineConfig({ plugins: [react()], server: { fs: { allow: [repo] } } });
