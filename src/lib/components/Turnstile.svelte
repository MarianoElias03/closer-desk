<script>
  import { onMount } from 'svelte';
  // Cloudflare's "are you a person" check. Only shown when the server has a Turnstile key.
  let { sitekey, token = $bindable('') } = $props();
  let box;
  onMount(() => {
    if (!sitekey) return;
    const render = () =>
      window.turnstile.render(box, { sitekey, callback: (t) => (token = t), 'expired-callback': () => (token = ''), 'error-callback': () => (token = '') });
    if (window.turnstile) return void render();
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = render;
    document.head.appendChild(s);
  });
</script>

{#if sitekey}<div bind:this={box}></div>{/if}
