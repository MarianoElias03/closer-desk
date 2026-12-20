/**
 * use:dictate on a <textarea> adds a small mic button in its bottom-right corner. Press it and talk:
 * what you say is typed into the box where the cursor was, live, until you press it again (or stop talking
 * for a while). Uses the browser's own speech recognition (Chrome, Edge, Safari); in browsers without it
 * (Firefox) no button appears. Works with bind:value, since every change fires an input event.
 */
const MIC = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const STOP = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>';
const SIZE = 30;
const INSET = 6;

let active = null; // only one box listens at a time

export function dictate(el) {
  if (typeof window === 'undefined') return {};
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  // inside the Closer Desk Android app the page can't hear you, so the app's own speech-to-text does it
  const native = window.CloserAppSpeech && typeof window.CloserAppSpeech.listen === 'function' ? window.CloserAppSpeech : null;
  if (!Rec && !native) return {};

  // Android Chrome repeats itself in continuous mode, so there it listens a phrase at a time and restarts
  const android = /Android/i.test(navigator.userAgent);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dictate-btn';
  btn.title = 'Dictate (talk and it types)';
  btn.setAttribute('aria-label', 'Dictate');
  btn.innerHTML = MIC;
  el.after(btn);
  el.classList.add('has-dictate');

  const place = () => {
    // sit over the box's bottom-right corner, whatever gap the parent puts between rows
    const p = el.parentElement;
    const cs = p ? getComputedStyle(p) : null;
    const gap = cs && /grid|flex/.test(cs.display) ? parseFloat(cs.rowGap) || 0 : 0;
    btn.style.marginTop = `${-(SIZE + INSET + gap)}px`;
  };
  place();

  let rec = null;
  let on = false;
  let before = '';
  let after = '';

  const write = (text) => {
    const join = (a, b) => (a && b && !/\s$/.test(a) && !/^[\s.,!?]/.test(b) ? `${a} ${b}` : a + b);
    let mid = text.trim();
    // capitalise at the start of the box or after a full stop
    if (mid && (!before.trim() || /[.!?]\s*$/.test(before))) mid = mid[0].toUpperCase() + mid.slice(1);
    let v = join(join(before, mid), after);
    const max = el.maxLength > 0 ? el.maxLength : Infinity;
    if (v.length > max) v = v.slice(0, max);
    el.value = v;
    const caret = Math.min(join(before, mid).length, v.length);
    el.setSelectionRange?.(caret, caret);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const listen = () => {
    rec = new Rec();
    rec.lang = navigator.language || 'en-AU';
    rec.interimResults = true;
    rec.continuous = !android;
    rec.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      write(text);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stop();
        btn.title = 'Microphone blocked. Allow it in the browser (the icon in the address bar), then try again.';
        btn.classList.add('blocked');
      }
    };
    rec.onend = () => {
      if (!on) return;
      // keep going after a pause: what was said so far becomes part of the text before the cursor
      const v = el.value;
      before = v.slice(0, v.length - after.length);
      try {
        listen();
      } catch {
        stop();
      }
    };
    rec.start();
  };

  function start() {
    if (active && active !== stop) active();
    const v = el.value;
    const at = document.activeElement === el ? el.selectionStart : v.length;
    before = v.slice(0, at);
    after = v.slice(el.selectionEnd ?? at);
    if (document.activeElement !== el) after = '';
    on = true;
    active = stop;
    btn.classList.add('on');
    btn.classList.remove('blocked');
    btn.innerHTML = STOP;
    btn.title = 'Stop dictating';
    btn.setAttribute('aria-label', 'Stop dictating');
    btn.setAttribute('aria-pressed', 'true');
    if (native) {
      const id = Math.random().toString(36).slice(2);
      window.__cdSpeech = window.__cdSpeech || {};
      window.__cdSpeech[id] = (text) => {
        delete window.__cdSpeech[id];
        if (text) write(text);
        stop();
      };
      native.listen(id);
      return;
    }
    try {
      listen();
    } catch {
      stop();
    }
  }

  function stop() {
    on = false;
    if (active === stop) active = null;
    try {
      rec?.stop();
    } catch {}
    rec = null;
    btn.classList.remove('on');
    btn.innerHTML = MIC;
    btn.title = 'Dictate (talk and it types)';
    btn.setAttribute('aria-label', 'Dictate');
    btn.setAttribute('aria-pressed', 'false');
  }

  // keep the cursor in the box so you can see where words land
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    on ? stop() : start();
  });
  // typing yourself takes over
  const onkey = () => on && stop();
  el.addEventListener('keydown', onkey);

  return {
    destroy() {
      stop();
      el.removeEventListener('keydown', onkey);
      btn.remove();
    }
  };
}
