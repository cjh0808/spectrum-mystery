import { defineConfig } from "vite";

// base: "./" —— dist/ 里的资源用相对路径，将来挂到任何静态托管的子目录都不改代码
export default defineConfig({
  base: "./",
  build: { target: "es2022", outDir: "dist" },
  server: { host: "127.0.0.1", port: 5310, open: false },
});
