import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"

export default defineConfig({
  plugins: [
      react(),
          tailwindcss(),
              VitePWA({
                    registerType: "autoUpdate",
                          manifest: {
                                  name: "Karacter Hub",
                                          short_name: "Karacter",
                                                  display: "standalone",
                                                          background_color: "#0b0b0f",
                                                                  theme_color: "#0b0b0f",
                                                                        },
                                                                            }),
                                                                              ],
                                                                                resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
                                                                                })