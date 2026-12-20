<script>
  // What's new: one post a day for everything that changed in Closer Desk (src/lib/changelog.js).
  import SiteHeader from '$lib/components/SiteHeader.svelte';
  import { CHANGELOG } from '$lib/changelog.js';

  const long = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const short = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
</script>

<svelte:head>
  <title>Changelog · Closer Desk</title>
  <meta name="description" content="What's new in Closer Desk: every update, one post a day." />
</svelte:head>

<SiteHeader />

<main class="cl">
  <header class="hero">
    <p class="kicker">Changelog</p>
    <h1>What's new in Closer Desk</h1>
    <p class="lede">Every update, written up once a day. Several changes on the same day go in that day's post.</p>
  </header>

  <ol class="posts">
    {#each CHANGELOG as post (post.date)}
      <li class="post" id={post.date}>
        <div class="when">
          <a href="#{post.date}" title={long(post.date)}><time datetime={post.date}>{short(post.date)}</time></a>
          <span class="yr">{post.date.slice(0, 4)}</span>
        </div>
        <article>
          <h2><a href="#{post.date}">{post.title}</a></h2>
          <p class="day">{long(post.date)}</p>
          <p class="intro">{post.intro}</p>
          <ul>
            {#each post.items as item}<li>{item}</li>{/each}
          </ul>
        </article>
      </li>
    {/each}
  </ol>
</main>

<style>
  .cl {
    max-width: 880px;
    margin: 0 auto;
    padding: 48px 20px 80px;
  }
  .hero {
    margin-bottom: 40px;
  }
  .kicker {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--blue);
  }
  .hero h1 {
    margin: 0 0 12px;
    font-size: clamp(30px, 6vw, 48px);
    line-height: 1.05;
  }
  .lede {
    margin: 0;
    font-size: 17px;
    color: var(--ink-2);
    max-width: 560px;
  }
  .posts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0;
  }
  .post {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr);
    gap: 24px;
    padding: 28px 0;
    border-top: 1px solid var(--line-2);
    scroll-margin-top: 80px;
  }
  .when {
    display: grid;
    align-content: start;
    gap: 2px;
    position: sticky;
    top: 84px;
    align-self: start;
  }
  .when a {
    color: var(--ink);
    font-weight: 700;
    font-size: 17px;
    text-decoration: none;
  }
  .yr {
    font-size: 13px;
    color: var(--ink-3);
  }
  article h2 {
    margin: 0 0 4px;
    font-size: 22px;
    line-height: 1.2;
  }
  article h2 a {
    color: inherit;
    text-decoration: none;
  }
  article h2 a:hover {
    text-decoration: underline;
  }
  .day {
    display: none;
    margin: 0 0 10px;
    font-size: 13px;
    color: var(--ink-3);
  }
  .intro {
    margin: 8px 0 12px;
    color: var(--ink-2);
    font-size: 16px;
    line-height: 1.5;
  }
  ul {
    margin: 0;
    padding-left: 20px;
    display: grid;
    gap: 8px;
    line-height: 1.5;
  }
  @media (max-width: 640px) {
    .cl {
      padding-top: 32px;
    }
    .post {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }
    .when {
      display: none;
    }
    .day {
      display: block;
    }
  }
</style>
