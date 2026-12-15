<script>
  // Docs: how to connect your own AI or scripts to Closer Desk (MCP), every tool it offers, limits,
  // and downloading your data. Sections down the side, so more can be added later.
  import { page } from '$app/state';
  import SiteHeader from '$lib/components/SiteHeader.svelte';
  let { data } = $props();

  const origin = $derived(page.url.origin);
  const SECTIONS = [
    ['overview', 'Overview'],
    ['keys', 'Getting a key'],
    ['connect', 'Connecting your AI'],
    ['requests', 'Making requests'],
    ['tools', 'Tool reference'],
    ['limits', 'Limits and errors'],
    ['export', 'Downloading your data'],
    ['privacy', 'Privacy and safety']
  ];
  const read = $derived(data.tools.filter((t) => !t.write));
  const write = $derived(data.tools.filter((t) => t.write));
  const curl = (body) => `curl ${origin}/mcp \\\n  -H "Authorization: Bearer $CLOSER_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${body}'`;
</script>

<svelte:head>
  <title>Docs · Closer Desk</title>
  <meta name="description" content="Connect your own AI or scripts to Closer Desk with MCP: keys, tools, examples and limits." />
</svelte:head>

<SiteHeader />

<div class="docs">
  <aside class="toc" aria-label="On this page">
    <span class="k">Docs</span>
    <nav>
      {#each SECTIONS as [id, label]}<a href="#{id}">{label}</a>{/each}
    </nav>
  </aside>

  <article>
    <h1>Closer Desk API</h1>
    <p class="lede">Connect your own AI assistant or scripts to your Closer Desk account. It speaks <a href="https://modelcontextprotocol.io" rel="noopener" target="_blank">MCP</a> (the Model Context Protocol), so Claude, Cursor and other MCP apps can use it directly, and anything that can send an HTTP request can too.</p>

    <section id="overview">
      <h2>Overview</h2>
      <ul>
        <li><b>Endpoint:</b> <code>{origin}/mcp</code>, using MCP over HTTP: one JSON-RPC message per <code>POST</code>, with a plain JSON reply.</li>
        <li><b>Sign-in:</b> a personal access key in the <code>Authorization: Bearer</code> header.</li>
        <li><b>What it covers:</b> your offers, leads and their history, calls with outcomes, packages and cash, transcripts, recording notes and call reviews, and your dialling numbers.</li>
        <li><b>Whose data:</b> a key only ever sees the account that made it.</li>
      </ul>
    </section>

    <section id="keys">
      <h2>Getting a key</h2>
      <ol>
        <li>Sign in and open <b>Settings → AI and data access</b>.</li>
        <li>Name the key after where it'll be used, like "Claude Desktop", and choose:
          <ul>
            <li><b>Read only</b>: can look things up, but can't change anything. Best for most uses.</li>
            <li><b>Read and write</b>: can also add and update leads and log contacts. Changes show on the lead's timeline as made "by" the key's name.</li>
          </ul>
        </li>
        <li>Copy the key straight away: it's shown once. It starts with <code>cd_</code>.</li>
      </ol>
      <p>Keep keys private, like a password. Delete one in Settings and it stops working immediately.</p>
    </section>

    <section id="connect">
      <h2>Connecting your AI</h2>
      <h3>Claude Code</h3>
      <pre><code>claude mcp add --transport http closer-desk {origin}/mcp \
  --header "Authorization: Bearer cd_your_key"</code></pre>
      <h3>Claude Desktop</h3>
      <p>Open <b>Settings → Developer → Edit Config</b> and add this (it needs <a href="https://nodejs.org" rel="noopener" target="_blank">Node.js</a> installed), then restart Claude Desktop:</p>
      <pre><code>{JSON.stringify({ mcpServers: { 'closer-desk': { command: 'npx', args: ['-y', 'mcp-remote', `${origin}/mcp`, '--header', 'Authorization: Bearer cd_your_key'] } } }, null, 2)}</code></pre>
      <h3>Cursor and other MCP apps</h3>
      <p>Add a remote (HTTP) MCP server with the address <code>{origin}/mcp</code> and the header <code>Authorization: Bearer cd_your_key</code>.</p>
      <p class="tip">Tip: ask your assistant to call <code>crm_overview</code> first. It lists your offers and the rules for using the rest.</p>
    </section>

    <section id="requests">
      <h2>Making requests</h2>
      <p>Each request is a JSON-RPC 2.0 message. List the tools your key can use:</p>
      <pre><code>{curl('{"jsonrpc":"2.0","id":1,"method":"tools/list"}')}</code></pre>
      <p>Call one, here the last 30 days of calls on an offer:</p>
      <pre><code>{curl('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_calls","arguments":{"offer":"My offer","outcome":"closed"}}}')}</code></pre>
      <p>The answer's <code>result.structuredContent</code> holds the data as JSON, and <code>result.content[0].text</code> holds the same as text. A tool that couldn't do what was asked answers with <code>result.isError: true</code> and says why.</p>
    </section>

    <section id="tools">
      <h2>Tool reference</h2>
      <p>{data.tools.length} tools. <b>Read only</b> keys see the first {read.length}; <b>read and write</b> keys see all of them.</p>
      {#each [['Looking things up', read], ['Changing things (read and write keys only)', write]] as [title, list]}
        <h3>{title}</h3>
        {#each list as t (t.name)}
          <div class="tool" id="tool-{t.name}">
            <div class="th"><code class="tn">{t.name}</code>{#if t.write}<span class="tag w">changes data</span>{:else}<span class="tag">read only</span>{/if}</div>
            <p>{t.description}</p>
            {#if t.params.length}
              <table>
                <thead><tr><th>Argument</th><th>Type</th><th>About</th></tr></thead>
                <tbody>
                  {#each t.params as p}<tr><td><code>{p.name}</code>{#if p.required} <span class="req">required</span>{/if}</td><td>{p.type}</td><td>{p.about}</td></tr>{/each}
                </tbody>
              </table>
            {/if}
          </div>
        {/each}
      {/each}
    </section>

    <section id="limits">
      <h2>Limits and errors</h2>
      <ul>
        <li><b>Speed:</b> up to 120 requests a minute per key, and up to 20 messages in one batch.</li>
        <li><b>401 Unauthorised:</b> the key is missing, wrong or deleted.</li>
        <li><b>429:</b> slow down for a minute.</li>
        <li><b>Read-only keys</b> asking for a tool that changes things get an error saying the key is read only.</li>
        <li><b>Change log:</b> <code>recent_changes</code> lists what your keys changed lately, so you can see what an assistant did.</li>
      </ul>
    </section>

    <section id="export">
      <h2>Downloading your data</h2>
      <p>In <b>Settings → AI and data access</b>, <b>Download my data</b> gives you one JSON file with your offers, leads and their history, calls with outcomes, notes, transcripts, reviews, pre-call answers, daily numbers and automations. It leaves out sign-ins, connected email accounts, access keys and saved secrets. Recordings themselves aren't in it: download those from each call.</p>
    </section>

    <section id="privacy">
      <h2>Privacy and safety</h2>
      <ul>
        <li><b>Keys:</b> only a scrambled copy is stored, never the key itself. Keys never get admin powers.</li>
        <li><b>Transcripts</b> can hold personal and health details. Only connect tools you trust, and prefer read-only keys.</li>
        <li><b>Your AI provider:</b> when your assistant reads your data, it goes to that AI's provider under their terms.</li>
        <li><b>Consent:</b> tools that contact or update leads respect the consent each lead gave (no calls, texts or emails they've opted out of).</li>
      </ul>
    </section>
  </article>
</div>

<style>
  .docs {
    max-width: 1120px;
    margin: 0 auto;
    padding: 32px 20px 64px;
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr);
    gap: 40px;
    align-items: start;
  }
  .toc {
    position: sticky;
    top: 80px;
    display: grid;
    gap: 8px;
  }
  .k {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-3);
  }
  .toc nav {
    display: grid;
    gap: 2px;
  }
  .toc a {
    padding: 6px 10px;
    border-radius: 8px;
    color: var(--ink-2);
    font-weight: 600;
    font-size: 14px;
    text-decoration: none;
  }
  .toc a:hover {
    background: var(--iron-soft);
    color: var(--ink);
  }
  article {
    min-width: 0;
    line-height: 1.6;
    font-size: 15.5px;
  }
  h1 {
    margin: 0 0 10px;
    font-size: clamp(30px, 4vw, 42px);
  }
  .lede {
    font-size: 17.5px;
    color: var(--ink-2);
    margin: 0 0 8px;
  }
  section {
    padding-top: 28px;
    scroll-margin-top: 70px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 24px;
  }
  h3 {
    margin: 20px 0 8px;
    font-size: 17px;
  }
  p,
  ul,
  ol {
    margin: 0 0 12px;
  }
  li + li {
    margin-top: 4px;
  }
  code {
    font-family: ui-monospace, 'SF Mono', Menlo, monospace;
    font-size: 0.88em;
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--iron-soft);
    overflow-wrap: anywhere;
  }
  pre {
    margin: 0 0 14px;
    padding: 14px 16px;
    border-radius: 12px;
    background: #0f1330;
    color: #e9ecff;
    overflow-x: auto;
    font-size: 13px;
    line-height: 1.55;
  }
  pre code {
    padding: 0;
    background: none;
    font-size: inherit;
    overflow-wrap: normal;
  }
  .tip {
    padding: 10px 14px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--blue) 9%, transparent);
  }
  .tool {
    margin: 0 0 12px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--raised, #fff);
  }
  .th {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 6px;
  }
  .tn {
    font-size: 15px;
    font-weight: 700;
  }
  .tag {
    font-size: 11.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--green, #16a34a) 14%, transparent);
    color: var(--green, #16a34a);
  }
  .tag.w {
    background: color-mix(in srgb, var(--red) 12%, transparent);
    color: var(--red);
  }
  .tool p {
    margin: 0 0 8px;
    font-size: 14.5px;
    color: var(--ink-2);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13.5px;
  }
  th,
  td {
    text-align: left;
    padding: 6px 8px;
    border-top: 1px solid var(--line);
    vertical-align: top;
  }
  th {
    font-size: 12px;
    color: var(--ink-3);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .req {
    font-size: 11px;
    color: var(--red);
    font-weight: 700;
  }
  @media (max-width: 820px) {
    .docs {
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
    }
    .toc {
      position: static;
    }
    .toc nav {
      display: flex;
      flex-wrap: wrap;
    }
    table,
    thead,
    tbody,
    tr,
    td {
      display: block;
    }
    thead {
      display: none;
    }
    td {
      border: 0;
      padding: 2px 0;
    }
    tr {
      border-top: 1px solid var(--line);
      padding: 6px 0;
    }
  }
</style>
