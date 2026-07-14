import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    conditions: [...defaultClientConditions, "onnxruntime-web-use-extern-wasm"]
  },
  build: {
    chunkSizeWarningLimit: 1300,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "editor-vendor",
              test: /node_modules[\\/](@blocknote|@mantine|prosemirror|@tiptap)[\\/]/,
              priority: 30
            },
            {
              name: "graph-vendor",
              test: /node_modules[\\/](@react-sigma|graphology|sigma|d3-)[\\/]/,
              priority: 25
            },
            {
              name: "document-vendor",
              test: /node_modules[\\/](streamdown|katex|mermaid|shiki|micromark|remark|rehype)[\\/]/,
              priority: 20
            }
          ]
        }
      }
    },
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        pdf: resolve(__dirname, "pdf.html")
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true
  }
});
