import { json, error } from '@sveltejs/kit';
import { scheduleMeeting, cancelMeeting } from '$lib/server/teamMeetings.js';
import { allow } from '$lib/server/auth.js';

// a meeting with everyone in the team: { action: 'schedule', title, agenda, start, minutes, video, calendar }
// or { action: 'cancel', meetingId } (the guard has checked you're in the team)
export async function POST({ params, request, locals }) {
  const b = await request.json().catch(() => ({}));
  const me = locals.dataUserId;
  try {
    if (b.action === 'schedule') {
      if (!allow(`meet:${me}`, 20, 60 * 60e3)) throw new Error("That's a lot of meetings. Try again in a bit.");
      return json(await scheduleMeeting(params.id, me, b));
    }
    if (b.action === 'cancel') return json(await cancelMeeting(params.id, me, b.meetingId));
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
