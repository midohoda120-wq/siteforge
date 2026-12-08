const path = require("node:path");
const { defineConfig } = require("vite");

module.exports = defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        platform: path.resolve(__dirname, "platform/index.html")
      }
    }
  }
});
