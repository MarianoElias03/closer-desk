import { json } from '@sveltejs/kit';
import { smsThreads, smsUnread, phoneInfo } from '$lib/server/phone/index.js';

// the Inbox's Texts list (polled while it's open)
export function GET() {
  const phone = phoneInfo();
  return json({ phone, threads: phone ? smsThreads() : [], unread: phone ? smsUnread() : 0 });
}
