import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * The single-file plugin leaves the whole game (about 14 MB of script) in the page's <head>. A browser shows
 * nothing until it has read past the head, so the page stayed blank for as long as the download took: seconds on
 * a console or a slow connection. This moves the script to the end of <body>, after the loading message in
 * index.html, which can then be seen from the first moment (0.12.0).
 */
function scriptLast(): Plugin {
  return {
    name: 'powder-panic-script-last',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (!page || page.type !== 'asset' || typeof page.source !== 'string') return;
      const html = page.source;
      const headEnd = html.lastIndexOf('</head>');
      const start = html.indexOf('<script type="module"');
      const end = html.lastIndexOf('</script>', headEnd) + '</script>'.length;
      const bodyEnd = html.lastIndexOf('</body>');
      if (start < 0 || end <= start || end > headEnd || bodyEnd < headEnd) return;     // already in the body, or not as expected
      page.source = html.slice(0, start) + html.slice(end, bodyEnd) + html.slice(start, end) + '\n' + html.slice(bodyEnd);
    },
  };
}

// One self-contained index.html so the prototype can be shared as a single file.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile(), scriptLast()],
  build: { target: 'es2020', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 4000 },
});
