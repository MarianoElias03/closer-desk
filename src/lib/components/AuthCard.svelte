<script>
  // The card the signed-out pages share (sign in, sign up, verify, reset): brand on top, content inside.
  let { children, wide = false } = $props();
</script>

<div class="wrap">
  <div class="card panel" class:wide>
    <div class="brand">
      <span class="mark" aria-hidden="true"><i class="t-red"></i><i class="t-blue"></i><i class="t-yellow"></i><i class="t-green"></i></span>
      <span class="name">Closer Desk<small>Sales tracker</small></span>
    </div>
    {@render children()}
  </div>
</div>

<style>
  .wrap {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px 16px;
    background: var(--chalk);
  }
  .card {
    box-sizing: border-box;
    width: min(400px, 100%);
    padding: 28px;
    display: grid;
    gap: 14px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .mark {
    display: inline-flex;
    gap: 3px;
    align-items: end;
    height: 26px;
  }
  .mark i {
    width: 6px;
    border-radius: 3px;
    background: var(--tone);
    height: 100%;
  }
  .mark i:nth-child(2) {
    height: 80%;
  }
  .mark i:nth-child(3) {
    height: 65%;
  }
  .mark i:nth-child(4) {
    height: 90%;
  }
  .name {
    font-weight: 800;
    font-size: 17px;
    display: grid;
    line-height: 1.1;
  }
  .name small {
    font-weight: 500;
    font-size: 12px;
    color: var(--ink-3);
  }
  .card.wide {
    width: min(720px, 100%);
  }
  .card :global(h1) {
    margin: 6px 0 0;
    font-size: 26px;
  }
  .card :global(p) {
    margin: 0;
  }
  .card :global(form) {
    display: grid;
    gap: 14px;
  }
  .card :global(.err) {
    display: flex;
    gap: 6px;
    align-items: center;
    color: var(--red);
    font-weight: 600;
    font-size: 14px;
  }
  .card :global(.ok) {
    color: var(--ink-2);
    font-size: 14px;
    background: var(--line-2);
    padding: 10px 12px;
    border-radius: 10px;
  }
  .card :global(.btn.wide) {
    justify-content: center;
    height: 44px;
  }
  .card :global(.links) {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 14px;
  }
  .card :global(.linkbtn) {
    background: none;
    border: 0;
    padding: 0;
    color: var(--blue);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .card :global(.check) {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 14px;
    line-height: 1.4;
  }
  .card :global(.or) {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--ink-3);
    font-size: 13px;
  }
  .card :global(.or)::before,
  .card :global(.or)::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--line-2);
  }
  .card :global(.btn.google) {
    gap: 10px;
    text-decoration: none;
    background: var(--raised, #fff);
    border: 1px solid var(--line);
  }
  .card :global(.small) {
    font-size: 12.5px;
  }
</style>
