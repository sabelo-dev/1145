import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";

const mobileEntry: Plugin = {
  name: "lease-entry-as-index",
  enforce: "post",
  generateBundle(_options, bundle) {
    const page = bundle["lease.html"];
    if (page) page.fileName = "index.html";
  },
};

export default defineConfig({
  plugins: [react(), mobileEntry],
  define: {
    "import.meta.env.VITE_NATIVE_APP_SCHEME": JSON.stringify("io.lifestyle1145.lease"),
    __ANDROID_PUSH_CONFIGURED__: "false",
  },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: {
    outDir: "dist-lease",
    target: "es2020",
    rollupOptions: { input: path.resolve(__dirname, "lease.html") },
  },
});
