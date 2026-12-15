// Who runs this Closer Desk, for the terms and privacy pages (set in the server's .env).
export const legal = () => ({
  operator: process.env.OPERATOR_NAME || 'the operator of this site',
  contact: process.env.CONTACT_EMAIL || process.env.MAIL_FROM?.match(/<([^>]+)>/)?.[1] || process.env.SMTP_USER || '',
  updated: process.env.LEGAL_UPDATED || '15 December 2026'
});
