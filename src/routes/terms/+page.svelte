<script>
  import LegalPage from '$lib/components/LegalPage.svelte';
  let { data } = $props();
</script>

<LegalPage title="Terms of use" updated={data.updated}>
  <p>Closer Desk is a sales tracker for closers and setters, run by {data.operator}. By making an account you agree to these terms. If you don't agree, don't use it.</p>

  <h2>Your account</h2>
  <ul>
    <li>Give a real email address and keep your password to yourself. You're responsible for what happens on your account.</li>
    <li>One person per account. Don't share it or sign up for someone else.</li>
    <li>You can stop using Closer Desk at any time and ask us to delete your account{data.contact ? ` by emailing ${data.contact}` : ''}.</li>
  </ul>

  <h2>Your data, and the people in it</h2>
  <ul>
    <li>What you put in (offers, leads, calls, notes, recordings) stays yours. We don't sell it or use it to market to your leads.</li>
    <li>You're responsible for having the right to store and use the details of the people you add, and for following the laws on contacting them (including spam and do-not-call rules).</li>
    <li>Only upload a call recording if everyone on the call knew it was being recorded and agreed, as the law where you and they are requires.</li>
  </ul>

  <h2>Fair use</h2>
  <ul>
    <li>Don't use Closer Desk for anything illegal, to send spam, or to harass anyone.</li>
    <li>Don't try to get into other people's accounts, test the security without permission, or put heavy automated load on the service.</li>
    <li>Accounts have limits on recording storage and monthly transcription. We can change them.</li>
  </ul>

  <h2>The service</h2>
  <ul>
    <li>Closer Desk is provided as is. We work to keep it running and your data safe, but we can't promise it will always be available or error free. Keep your own copies of anything you can't afford to lose.</li>
    <li>Features that connect to other services (Google, Fathom, Tally, Zoom and others) depend on those services and their terms.</li>
    <li>As far as the law allows, we aren't liable for indirect losses, such as lost sales or profits, from using or not being able to use Closer Desk. Nothing here limits rights you have under the Australian Consumer Law.</li>
    <li>We can suspend or close an account that breaks these terms. We can change these terms; if the change is significant we'll tell you by email or in the app.</li>
  </ul>

  <h2>Contact</h2>
  <p>{data.contact ? `Questions: ${data.contact}.` : 'Questions: contact the person who runs this site.'} These terms are governed by the laws of Queensland, Australia.</p>
</LegalPage>
