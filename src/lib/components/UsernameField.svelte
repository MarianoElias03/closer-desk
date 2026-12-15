<script>
  // A username box that checks, as you type, whether the name is free (used on sign-up, welcome and Edit profile).
  let { value = $bindable(''), ok = $bindable(false), label = 'Username', current = '' } = $props();
  let note = $state('');
  let timer;
  $effect(() => {
    const v = value.trim().replace(/^@/, '').toLowerCase();
    clearTimeout(timer);
    if (!v) return ((note = ''), (ok = false));
    if (current && v === current.toLowerCase()) return ((note = "That's yours"), (ok = true));
    note = 'Checking';
    ok = false;
    timer = setTimeout(async () => {
      try {
        const j = await fetch(`/api/auth/username?u=${encodeURIComponent(v)}`).then((r) => r.json());
        if (value.trim().replace(/^@/, '').toLowerCase() !== v) return;
        ok = !!j.ok;
        note = j.ok ? `@${j.username} is free` : j.why || 'Not available';
      } catch {
        note = '';
        ok = true; // the server checks again on save
      }
    }, 350);
  });
</script>

<label class="field">
  {label}
  <span class="at">
    <span class="pre" aria-hidden="true">@</span>
    <input bind:value autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="31" required placeholder="yourname" />
  </span>
  {#if note}<span class="note" class:good={ok} class:bad={!ok && note !== 'Checking'}>{note}</span>{/if}
</label>

<style>
  .at {
    position: relative;
    display: block;
  }
  .pre {
    position: absolute;
    left: 12px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    font-weight: 600;
    pointer-events: none;
  }
  .at input {
    padding-left: 28px;
    width: 100%;
  }
  .note {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-3);
  }
  .note.good {
    color: var(--green);
  }
  .note.bad {
    color: var(--red);
  }
</style>
