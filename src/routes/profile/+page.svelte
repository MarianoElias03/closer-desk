<script>
  import { dictate } from '$lib/dictate.js';
  // Edit profile: your photo (or an icon and colour), the name people see, and a short bio.
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from '$lib/components/Icon.svelte';
  import Avatar from '$lib/components/Avatar.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { signOut } from '$lib/signOut.js';
  import UsernameField from '$lib/components/UsernameField.svelte';

  let { data } = $props();

  const ICONS = ['spark', 'phone', 'handshake', 'trophy', 'bolt', 'chart', 'users', 'calendar', 'record', 'layers', 'dollar', 'today'];
  const COLORS = ['#2563eb', '#c2410c', '#15803d', '#7c3aed', '#be185d', '#0f766e', '#b45309', '#334155'];

  const saved = $derived(page.data.user?.profile);
  let first = $state(data.me.first);
  let last = $state(data.me.last);
  let handle = $state(data.me.username);
  let handleOk = $state(true);
  const name = $derived(`${first} ${last}`.trim());
  let bio = $state(page.data.user?.profile?.bio || '');
  let icon = $state(page.data.user?.profile?.icon || null);
  let color = $state(page.data.user?.profile?.color || COLORS[0]);
  let busy = $state(false);
  let picker = $state(null);
  const preview = $derived({ ...saved, name: name || saved?.username, icon, color });
  const dirty = $derived(!!saved && (first !== data.me.first || last !== data.me.last || handle.replace(/^@/, '').toLowerCase() !== data.me.username || bio !== saved.bio || icon !== saved.icon || color !== saved.color));

  async function save(e) {
    e?.preventDefault();
    busy = true;
    try {
      const r = await fetch('/api/profile', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ first, last, username: handle, bio, icon, color }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save it');
      toast('Profile saved');
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }

  // shrink the photo to a 256px square (centre crop) before it goes up
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that photo'))), 'image/webp', 0.88);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("That file isn't a photo we can read"));
      };
      img.src = url;
    });
  }
  async function upload(e) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!f) return;
    busy = true;
    try {
      const blob = await shrink(f);
      const r = await fetch('/api/profile/photo', { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not upload it');
      toast('Photo saved');
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function removePhoto() {
    if (!(await ask('Remove your photo? Your icon shows instead.', { yes: 'Yes, remove' }))) return;
    const r = await fetch('/api/profile/photo', { method: 'DELETE' });
    if (!r.ok) return toast('Could not remove it', 'error');
    toast('Photo removed');
    invalidateAll();
  }
</script>

<svelte:head><title>Edit profile · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Edit profile</h1>
  <p class="muted">How you show up in Closer Desk: in the corner of the sidebar, and to your team.</p>
</header>

<form class="panel prof" onsubmit={save}>
  <div class="pic">
    <Avatar profile={preview} size={96} />
    <div class="picacts">
      <button type="button" class="btn small" onclick={() => picker.click()} disabled={busy}><Icon name="upload" size={14} />{saved?.photo ? 'Change photo' : 'Upload a photo'}</button>
      {#if saved?.photo}<button type="button" class="btn small ghost danger" onclick={removePhoto} disabled={busy}><Icon name="trash" size={14} />Remove photo</button>{/if}
      <span class="faint small">JPEG, PNG or WebP. It's cropped to a square.</span>
    </div>
    <input type="file" accept="image/jpeg,image/png,image/webp" bind:this={picker} onchange={upload} hidden />
  </div>

  <fieldset>
    <legend>{saved?.photo ? 'Icon and colour (shown if you remove your photo)' : 'Icon and colour'}</legend>
    <div class="icons" role="radiogroup" aria-label="Icon">
      <button type="button" role="radio" aria-checked={!icon} class="ico" class:on={!icon} onclick={() => (icon = null)} title="Your initials">Aa</button>
      {#each ICONS as i}
        <button type="button" role="radio" aria-checked={icon === i} class="ico" class:on={icon === i} onclick={() => (icon = i)} aria-label={i}><Icon name={i} size={18} /></button>
      {/each}
    </div>
    <div class="colors" role="radiogroup" aria-label="Colour">
      {#each COLORS as c}
        <button type="button" role="radio" aria-checked={color === c} class="sw" class:on={color === c} style:--c={c} onclick={() => (color = c)} aria-label="Colour {c}"></button>
      {/each}
    </div>
  </fieldset>

  <div class="names">
    <label class="field">First name<input bind:value={first} maxlength="40" required /></label>
    <label class="field">Last name<input bind:value={last} maxlength="40" required /></label>
  </div>
  <p class="faint small">Only people in a team with you see your name, and they can search for you by it.</p>
  <UsernameField bind:value={handle} bind:ok={handleOk} current={data.me.username} />
  <p class="faint small">Your username is public: it's how people find you. You can sign in with it too.</p>
  <label class="field">Bio <span class="faint">({300 - bio.length} left)</span>
    <textarea use:dictate bind:value={bio} rows="4" maxlength="300" placeholder="What you sell, who you close for, what you're working on"></textarea>
  </label>

  <div class="acts">
    <button type="button" class="btn small ghost signout" onclick={signOut}><Icon name="logout" size={15} />Sign out</button>
    <a class="btn small ghost" href="/u/{data.me.username}">View my profile</a>
    <a class="btn small ghost" href="/settings">Back to Settings</a>
    <button class="btn small primary" disabled={busy || !dirty || !handleOk}>{busy ? 'Saving' : 'Save profile'}</button>
  </div>
</form>

<style>
  .names {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .top h1 {
    margin: 0 0 4px;
  }
  .top {
    margin-bottom: 16px;
  }
  .prof {
    max-width: 640px;
    padding: 22px;
    display: grid;
    gap: 16px;
  }
  .pic {
    display: flex;
    gap: 18px;
    align-items: center;
    flex-wrap: wrap;
  }
  .picacts {
    display: grid;
    gap: 6px;
    justify-items: start;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    display: grid;
    gap: 10px;
  }
  legend {
    padding: 0;
    margin-bottom: 8px;
    font-size: 13px;
    font-weight: 600;
  }
  .icons,
  .colors {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ico {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
    color: var(--ink-2);
    font: inherit;
    font-weight: 800;
    font-size: 13px;
    cursor: pointer;
  }
  .ico.on {
    border-color: var(--blue);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--blue) 30%, transparent);
    color: var(--ink);
  }
  .sw {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 3px solid var(--raised, #fff);
    background: var(--c);
    box-shadow: 0 0 0 1px var(--line);
    cursor: pointer;
  }
  .sw.on {
    box-shadow: 0 0 0 2px var(--ink);
  }
  .field textarea {
    resize: vertical;
    font: inherit;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
  }
  .signout {
    margin-right: auto;
  }
  a.btn {
    text-decoration: none;
  }
</style>
