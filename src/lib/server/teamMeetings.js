import { db, asUser, getSettings } from './db.js';
import { gapi, personalOn, calLabel } from './calendars.js';
import { calendarAccounts } from './mail.js';
import { zoomConnected, createZoomMeeting, deleteZoomMeeting } from './zoom.js';
import { pushAll } from './push.js';
import './teams.js'; // makes team_members

/**
 * Team meetings: anyone in a team (or organisation) can schedule a call with everyone in it. It goes on
 * the organiser's own Google Calendar, with every member who has a confirmed email invited (Google sends
 * the invites), and a Google Meet or Zoom link from the organiser's own connections. It shows on the
 * team's timeline and each member gets a notification. The organiser (or the team's owner or an
 * admin, for the timeline entry) can cancel it.
 */
db.exec(`CREATE TABLE IF NOT EXISTS team_meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  agenda TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  video TEXT NOT NULL,
  join_url TEXT,
  cal_acct TEXT,
  event_id TEXT,
  zoom_id TEXT,
  invited INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS team_meetings_team ON team_meetings(team_id, start);`);

const role = (teamId, userId) => db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId))?.role;

/** What the organiser can use: their Google calendars (Meet needs one) and whether Zoom is connected. */
export function meetingOptions() {
  const calendars = [...(personalOn() ? [{ acct: '', label: 'Your personal calendar' }] : []), ...calendarAccounts().map((a) => ({ acct: a.email, label: a.email }))];
  return { calendars, meet: calendars.length > 0, zoom: zoomConnected() };
}

const shape = (r, me) => ({
  id: r.id,
  title: r.title,
  agenda: r.agenda,
  start: r.start,
  end: r.end,
  video: r.video,
  joinUrl: r.join_url,
  organiserId: r.user_id,
  createdAt: r.created_at,
  invited: r.invited,
  onCalendar: !!r.event_id,
  canCancel: r.user_id === Number(me)
});

/** Meetings still to come (or happening now), soonest first. */
export function upcomingMeetings(teamId, me) {
  const since = new Date(Date.now() - 2 * 3600e3).toISOString();
  return db.prepare('SELECT * FROM team_meetings WHERE team_id = ? AND end > ? ORDER BY start').all(Number(teamId), since).map((r) => shape(r, me));
}
/** Every meeting scheduled in the team (for the timeline), newest first. */
export const allMeetings = (teamId, me, limit = 60) =>
  db.prepare('SELECT * FROM team_meetings WHERE team_id = ? ORDER BY created_at DESC LIMIT ?').all(Number(teamId), limit).map((r) => shape(r, me));

const isoOk = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s));

/** Schedule one. Runs as the organiser (their calendars and Zoom). Returns { id, warns }. */
export async function scheduleMeeting(teamId, userId, b) {
  if (!role(teamId, userId)) throw new Error('Not in this team');
  const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!title) throw new Error('Give the meeting a name');
  const agenda = String(b.agenda || '').replace(/\r/g, '').trim().slice(0, 2000);
  if (!isoOk(b.start)) throw new Error('Pick a date and time');
  const start = new Date(b.start).toISOString();
  const mins = Math.round(Number(b.minutes) || 30);
  if (mins < 5 || mins > 600) throw new Error('Pick a length between 5 minutes and 10 hours');
  if (Date.parse(start) < Date.now() - 5 * 60e3) throw new Error('That time has already passed');
  const end = new Date(Date.parse(start) + mins * 60e3).toISOString();
  const video = b.video === 'zoom' ? 'zoom' : 'meet';
  const opts = meetingOptions();
  if (video === 'meet' && !opts.meet) throw new Error('Google Meet needs a Google calendar. Connect one in Settings first.');
  if (video === 'zoom' && !opts.zoom) throw new Error('Zoom is not connected. Add it in Settings first.');
  const acct = opts.calendars.some((c) => c.acct === (b.calendar ?? '')) ? b.calendar ?? '' : opts.calendars[0]?.acct;
  const tz = getSettings().timezone;
  const team = db.prepare('SELECT name FROM teams WHERE id = ?').get(Number(teamId))?.name || 'your team';
  // everyone else in the team with a confirmed email
  const guests = db
    .prepare('SELECT u.email FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? AND m.user_id != ? AND u.disabled = 0 AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL')
    .all(Number(teamId), Number(userId))
    .map((r) => r.email.toLowerCase());
  const warns = [];
  let joinUrl = null;
  let zoomId = null;
  if (video === 'zoom') {
    const m = await createZoomMeeting(`${team}: ${title}`, start, end, tz);
    joinUrl = m.joinUrl;
    zoomId = m.id;
  }
  let eventId = null;
  if (acct != null) {
    const body = {
      summary: `${team}: ${title}`,
      description: `${joinUrl ? `Join Zoom: ${joinUrl}\n\n` : ''}${agenda ? agenda + '\n\n' : ''}Scheduled from Closer Desk for everyone in ${team}.`,
      start: { dateTime: start, timeZone: tz },
      end: { dateTime: end, timeZone: tz },
      ...(joinUrl ? { location: joinUrl } : {}),
      ...(video === 'meet' ? { conferenceData: { createRequest: { requestId: `cd-team-${teamId}-${Date.now()}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
      ...(guests.length ? { attendees: guests.map((email) => ({ email })), guestsCanSeeOtherGuests: true } : {}),
      extendedProperties: { private: { closerDeskTeamMeeting: String(teamId) } }
    };
    try {
      const ev = await gapi(acct, 'POST', '', body, { sendUpdates: guests.length ? 'all' : 'none', ...(video === 'meet' ? { conferenceDataVersion: '1' } : {}) });
      eventId = ev.id;
      joinUrl = ev.hangoutLink || ev.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri || joinUrl;
    } catch (e) {
      // Meet only exists on a calendar event; Zoom still works without one
      if (zoomId) await deleteZoomMeeting(zoomId).catch(() => {});
      throw new Error(`It couldn't go on ${calLabel(acct)}: ${e.message}`);
    }
  } else warns.push('No Google calendar is connected, so nobody got a calendar invite. The Zoom link is on the timeline.');
  if (video === 'meet' && !joinUrl) warns.push("Google didn't add a Meet link. Add one to the event in Google Calendar.");
  const id = db
    .prepare('INSERT INTO team_meetings(team_id, user_id, title, agenda, start, end, video, join_url, cal_acct, event_id, zoom_id, invited, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(Number(teamId), Number(userId), title, agenda, start, end, video, joinUrl, acct ?? null, eventId, zoomId, eventId ? guests.length : 0, new Date().toISOString()).lastInsertRowid;
  // a notification for everyone else
  const who = db.prepare("SELECT COALESCE(NULLIF(name, ''), username) n FROM users WHERE id = ?").get(Number(userId))?.n || 'Someone';
  const when = new Date(start).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });
  for (const m of db.prepare('SELECT user_id FROM team_members WHERE team_id = ? AND user_id != ?').all(Number(teamId), Number(userId)))
    asUser(m.user_id, () => pushAll({ title: `${who} scheduled ${title}`, body: `${team}, ${when}`, url: `/teams/${Number(teamId)}`, tag: `meeting-${id}` })).catch(() => {});
  return { id, joinUrl, invited: eventId ? guests.length : 0, warns };
}

/** Cancel: only the organiser (it's their calendar event and Zoom meeting). Google tells the guests. */
export async function cancelMeeting(teamId, userId, meetingId) {
  const r = db.prepare('SELECT * FROM team_meetings WHERE id = ? AND team_id = ?').get(Number(meetingId), Number(teamId));
  if (!r) throw new Error('That meeting is gone');
  if (r.user_id !== Number(userId)) throw new Error('Only the person who scheduled it can cancel it');
  const warns = [];
  if (r.event_id) {
    const g = await gapi(r.cal_acct || '', 'DELETE', `/${encodeURIComponent(r.event_id)}`, null, { sendUpdates: 'all' }).catch((e) => ({ error: e.message }));
    if (g?.error) warns.push(`It's still on your calendar (${g.error}). Delete it there.`);
  }
  if (r.zoom_id) await deleteZoomMeeting(r.zoom_id).catch((e) => warns.push(`The Zoom meeting is still there (${e.message}).`));
  db.prepare('DELETE FROM team_meetings WHERE id = ?').run(r.id);
  return { warns };
}

/** A team is deleted: its meetings' records go (the calendar events stay with whoever made them). */
export const forgetTeamMeetings = (teamId) => db.prepare('DELETE FROM team_meetings WHERE team_id = ?').run(Number(teamId));
