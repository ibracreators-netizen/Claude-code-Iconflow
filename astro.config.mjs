import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// L'adresse du site sert au sitemap, aux liens canoniques et à Open Graph.
export default defineConfig({
  site: 'https://iconflow.fr',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  integrations: [sitemap()],
});
