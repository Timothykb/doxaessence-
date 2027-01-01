import { defineConfig } from 'vite';
/** An artifact is one page, so the script and styles go inside index.html. */
const onePage = {
  name: 'one-page', enforce: 'post',
  generateBundle(_, bundle) {
    const html = bundle['index.html'];
    for (const [name, f] of Object.entries(bundle)) {
      if (name === 'index.html') continue;
      const js = name.endsWith('.js'), tag = js ? /<script type="module"[^>]*src=[^>]*><\/script>/ : /<link rel="stylesheet"[^>]*>/;
      if (!tag.test(html.source)) this.error(`${name} cannot be placed in index.html`);
      html.source = js ? html.source.replace(tag, '').replace('</body>', () => `<script type="module">${f.code.replaceAll('</script', '<\\/script')}</script></body>`) : html.source.replace(tag, () => `<style>${f.source}</style>`);
      delete bundle[name];
    }
  },
};
export default defineConfig({ base: './', oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } }, build: { target: 'es2022', assetsInlineLimit: 1e6, modulePreload: false }, plugins: [onePage] });
