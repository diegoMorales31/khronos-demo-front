import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    "name": "khronos-demo-front",
    "compatibilityDate": "2026-11-17",
    "observability": {
      "enabled": true
    },
    "assets": {
      "notFoundHandling": "single-page-application"
    }
  }
});
