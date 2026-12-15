<script>
  // Someone's picture: their photo, else their chosen icon on their colour, else their initials.
  import Icon from './Icon.svelte';
  // profile: { name, username, photo, icon, color }
  let { profile, size = 36 } = $props();
  const initials = $derived(
    String(profile?.name || profile?.username || '?')
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('')
  );
</script>

<span class="av" style:--s="{size}px" style:--c={profile?.color || '#334155'} aria-hidden="true">
  {#if profile?.photo}
    <img src={profile.photo} alt="" width={size} height={size} />
  {:else if profile?.icon}
    <Icon name={profile.icon} size={Math.round(size * 0.5)} />
  {:else}
    <span class="ini">{initials}</span>
  {/if}
</span>

<style>
  .av {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: var(--s);
    height: var(--s);
    border-radius: 50%;
    overflow: hidden;
    background: var(--c);
    color: #fff;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .ini {
    font-weight: 800;
    font-size: calc(var(--s) * 0.38);
    letter-spacing: 0.02em;
  }
</style>
