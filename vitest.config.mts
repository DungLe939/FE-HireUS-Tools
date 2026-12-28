import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Cấu hình kiểm thử thuần bằng Node và ánh xạ alias hiện có của Frontend.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Cho phép Vitest kiểm thử trực tiếp các module gắn marker server-only của Next.js.
      "server-only": fileURLToPath(
        new URL("./src/test/server-only-stub.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
  },
});
