// Generates the install icons in public/ from favicon.svg: npm run generate-pwa-assets.
// The icons are committed, so run it again only when the mark changes.
import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// The mark's own background, so the padding a maskable or iOS icon needs blends into it
const markBackground = '#1f1b16'

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: markBackground } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: markBackground } },
  },
  images: ['public/favicon.svg'],
})
