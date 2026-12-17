import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { cities } from '../cities/cities.mjs'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'city-pages',
      enforce: 'post',
      // Emit physical entry points so a Pages reload needs no SPA rewrite.
      generateBundle(_, bundle) {
        const index = bundle['index.html']
        if (index?.type !== 'asset') this.error('Missing HTML entry')
        for (const city of cities()) {
          this.emitFile({ type: 'asset', fileName: `${city.id}/index.html`, source: index.source })
        }
      },
    },
  ],
  define: { __CITIES__: JSON.stringify(cities()) },
  build: { chunkSizeWarningLimit: 1800 },
})
