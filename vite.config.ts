import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/react/') ||
              id.includes('\\react\\') ||
              id.includes('/react-dom/') ||
              id.includes('\\react-dom\\') ||
              id.includes('/lucide-react/') ||
              id.includes('\\lucide-react\\') ||
              id.includes('/zod/') ||
              id.includes('\\zod\\')
            ) {
              return 'vendor';
            }
          }
          if (
            id.includes('/src/engine/scenarios/') ||
            id.includes('\\src\\engine\\scenarios\\')
          ) {
            return 'scenarios';
          }
          if (
            id.includes('/src/engine/reports/') ||
            id.includes('\\src\\engine\\reports\\') ||
            id.includes('/src/engine/evaluator/') ||
            id.includes('\\src\\engine\\evaluator\\')
          ) {
            return 'engine-reports';
          }
          if (
            id.includes('/src/engine/') ||
            id.includes('\\src\\engine\\')
          ) {
            return 'engine';
          }
          return undefined;
        },
      },
    },
  },
});
