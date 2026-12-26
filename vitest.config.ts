import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    // Exclude macOS resource-fork binary files unpacked from ZIP archives and nested repo
    exclude: [
      "**/node_modules/**",
      "**/__MACOSX/**",
      "**/._*",
      "social.ai/**",
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
});
