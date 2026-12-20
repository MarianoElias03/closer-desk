import adapter from '@sveltejs/adapter-node';

// Content-Security-Policy: what pages may load, and from where. SvelteKit adds a nonce to its own inline
// scripts. Everything else must come from Closer Desk itself, apart from:
// - the Archivo font (Google Fonts)
// - the Cloudflare Turnstile bot check on sign-up (a script and a small frame)
// - images anywhere (email signatures can point at Gmail's image servers)
const CF = 'https://challenges.cloudflare.com';
export default {
  kit: {
    adapter: adapter({ out: 'build' }),
    csp: {
      mode: 'auto',
      directives: {
        'default-src': ['self'],
        'script-src': ['self', CF],
        'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
        'font-src': ['self', 'https://fonts.gstatic.com'],
        'img-src': ['self', 'data:', 'blob:', 'https:'],
        // Instagram videos and voice messages play from Meta's CDN
        'media-src': ['self', 'blob:', 'https:'],
        'connect-src': ['self'],
        // phone systems' dialers (Integrations)
        'frame-src': ['self', CF, 'https://workspace.aircall.io', 'https://app.justcall.io', 'https://dialpad.com'],
        'worker-src': ['self'],
        'manifest-src': ['self'],
        'object-src': ['none'],
        'base-uri': ['self'],
        'form-action': ['self'],
        'frame-ancestors': ['none']
      }
    }
  }
};
