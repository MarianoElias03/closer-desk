// This browser's notifications: turn on (ask permission, subscribe, tell the server) or off.
const SW = '/push-sw.js';
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function reg() {
  return (await navigator.serviceWorker.getRegistration(SW)) || navigator.serviceWorker.register(SW, { scope: '/' });
}
const b64ToBytes = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
function deviceName() {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Browser';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return `${br} on ${os}`.trim();
}

/** Is this browser getting notifications? */
export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const r = await navigator.serviceWorker.getRegistration(SW);
  const sub = await r?.pushManager.getSubscription();
  if (!sub) return 'off';
  const j = await fetch(`/api/push?endpoint=${encodeURIComponent(sub.endpoint)}`).then((x) => x.json()).catch(() => ({}));
  return j.subscribed ? 'on' : 'off';
}

export async function pushOn() {
  if (!pushSupported()) throw new Error("This browser can't show notifications");
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser’s site settings.');
  const r = await reg();
  await navigator.serviceWorker.ready;
  const { key } = await fetch('/api/push').then((x) => x.json());
  let sub = await r.pushManager.getSubscription();
  // a subscription made with another key won't work; start again
  if (sub && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey || []))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== key) {
    await sub.unsubscribe();
    sub = null;
  }
  try {
    sub ||= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  } catch (e) {
    // the browser couldn't reach its push service: Brave with Google push turned off, or a Chromium
    // build without Google's services (Fedora, Flatpak, ungoogled)
    if (/push service/i.test(e?.message || '') || e?.name === 'AbortError')
      throw new Error(
        /brave/i.test(navigator.userAgent) || navigator.brave
          ? "Brave has push turned off. In brave://settings/privacy turn on 'Use Google services for push messaging', restart Brave and try again."
          : "This browser can't reach a push service (some Chromium builds, like Fedora's, leave it out). Use Chrome, Edge or Firefox for notifications."
      );
    throw e;
  }
  const res = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), device: deviceName() }) });
  if (!res.ok) throw new Error('Could not turn them on. Try again.');
}

export async function pushOff() {
  const r = await navigator.serviceWorker.getRegistration(SW);
  const sub = await r?.pushManager.getSubscription();
  if (!sub) return;
  await fetch('/api/push', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
  await sub.unsubscribe();
}
