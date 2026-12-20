/**
 * Zoom Phone. Zoom doesn't offer an API we could confirm for sending texts, and its call webhooks need a
 * Zoom Marketplace app, so this plugin is calls only: Call buttons open the number in the Zoom app
 * (zoomphonecall://), which places it from your Zoom Phone number. Nothing to paste.
 */
export default {
  key: 'zoomphone',
  name: 'Zoom Phone',
  fields: [],
  help: 'Install the Zoom desktop or mobile app and sign in with your Zoom Phone account. Call buttons in Closer Desk then open the call in Zoom.',
  caps: { dialer: 'zoom', sms: false, calls: false, recordings: false, autoWebhook: false },
  async connect() {
    return { account: 'Zoom app', numbers: [], meta: {} };
  },
  async disconnect() {},
  async sendSms() {
    throw new Error('Zoom Phone texts can’t be sent from Closer Desk. Use the Zoom app.');
  },
  parse() {
    return [];
  }
};
