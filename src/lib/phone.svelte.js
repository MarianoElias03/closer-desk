// The in-app dialer for the account's phone system (Aircall, JustCall, Dialpad), or the Zoom app for
// Zoom Phone. Any tel: link in Closer Desk comes here when a phone system is added (+layout.svelte).

export const dialer = $state({ provider: null, name: '', open: false, started: false, loggedIn: null, error: '', number: '' });

let impl = null;
let queued = null;

/** E.164 for a number as typed on a lead (Australian local numbers get +61). */
export function e164(p) {
  const s = String(p || '').trim();
  const d = s.replace(/\D/g, '');
  if (!d) return '';
  if (s.startsWith('+')) return '+' + d;
  if (d.startsWith('61') && d.length > 9) return '+' + d;
  if (d.startsWith('0')) return '+61' + d.slice(1);
  return '+' + d;
}

export function usePhone(info) {
  if (dialer.provider === (info?.dialer || null)) return;
  dialer.provider = info?.dialer || null;
  dialer.name = info?.name || '';
  dialer.open = false;
  dialer.started = false;
  dialer.loggedIn = null;
  impl = null;
}

const DIALPAD = 'https://dialpad.com';

async function start(el) {
  dialer.error = '';
  const done = () => {
    dialer.loggedIn = true;
    if (queued) {
      const n = queued;
      queued = null;
      impl?.dial(n);
    }
  };
  try {
    if (dialer.provider === 'aircall') {
      const { default: AircallWorkspace } = await import('aircall-everywhere');
      const ws = new AircallWorkspace({ domToLoadWorkspace: `#${el.id}`, size: 'small', onLogin: done, onLogout: () => (dialer.loggedIn = false) });
      impl = {
        dial: (n) =>
          ws.send('dial_number', { phone_number: n }, (ok, data) => {
            if (!ok) dialer.error = data?.code === 'not_ready' || data?.code === 'no_answer' ? 'Sign in to Aircall in the panel first' : data?.message || 'Aircall couldn’t dial that number';
          })
      };
    } else if (dialer.provider === 'justcall') {
      const { JustCallDialer } = await import('@justcall/justcall-dialer-sdk');
      const d = new JustCallDialer({ dialerId: el.id, onLogin: done, onLogout: () => (dialer.loggedIn = false), onReady: async () => (await d.isLoggedIn().catch(() => false)) && done() });
      impl = {
        dial: async (n) => {
          await d.ready();
          d.dialNumber(n);
        }
      };
    } else if (dialer.provider === 'dialpad') {
      const f = document.createElement('iframe');
      f.src = `${DIALPAD}/apps/open`;
      f.title = 'Dialpad';
      f.allow = 'microphone; speaker-selection; autoplay; camera; display-capture; hid';
      f.setAttribute('sandbox', 'allow-popups allow-scripts allow-same-origin allow-forms');
      f.className = 'dp-frame';
      el.appendChild(f);
      window.addEventListener('message', (e) => {
        if (e.origin !== DIALPAD || e.data?.api !== 'opencti_dialpad') return;
        if (e.data.method === 'user_authentication') e.data.payload?.user_authenticated ? done() : (dialer.loggedIn = false);
      });
      impl = { dial: (n) => f.contentWindow?.postMessage({ api: 'opencti_dialpad', version: '1.0', method: 'initiate_call', payload: { phone_number: n, enable_current_tab: true } }, DIALPAD) };
    }
    dialer.started = true;
  } catch (e) {
    dialer.error = `Couldn’t load the ${dialer.name} dialer: ${e.message}`;
  }
}

/** Open the dialer (loading it the first time). */
export async function openDialer(el) {
  dialer.open = true;
  if (!dialer.started && el) await start(el);
}

/** Call a number through the phone system. Returns false when there's none (the tel: link goes ahead). */
export function callNumber(raw, el) {
  const n = e164(raw);
  if (!n || !dialer.provider) return false;
  dialer.number = n;
  if (dialer.provider === 'zoom') {
    location.href = `zoomphonecall://${encodeURIComponent(n)}`;
    return true;
  }
  dialer.open = true;
  if (!dialer.started) {
    queued = n;
    start(el);
  } else if (dialer.loggedIn === false || !impl) queued = n;
  else impl.dial(n);
  return true;
}
