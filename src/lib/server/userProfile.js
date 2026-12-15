import { db } from './db.js';
import { profileOf } from './profile.js';
import { closeSummary, sdrSummary } from '../stats.js';
import './teams.js';
import './teamFeed.js';

/**
 * Someone's profile page (/u/<username>), as one viewer sees it:
 * - everyone signed in: their username, picture, bio, when they joined, and their PUBLIC offers with each
 *   one's numbers (cash, closes, calls, dials) plus career totals across those offers, and their history.
 * - people in a team with them: also their first and last name, and their posts in the teams you share.
 * - themselves (and the site's admins): everything, private offers included, marked private.
 * Never leads, calls, prices or anything else inside an offer.
 */
const shares = (a, b) =>
  !!db.prepare('SELECT 1 FROM team_members x JOIN team_members y ON y.team_id = x.team_id WHERE x.user_id = ? AND y.user_id = ? LIMIT 1').get(Number(a), Number(b));

function offerStats(offerId) {
  const close = closeSummary(db.prepare('SELECT * FROM close_days WHERE offer_id = ?').all(offerId));
  const sdr = sdrSummary(db.prepare('SELECT * FROM sdr_days WHERE offer_id = ?').all(offerId));
  const span = db
    .prepare('SELECT min(d) first, max(d) last FROM (SELECT date d FROM close_days WHERE offer_id = ? UNION ALL SELECT date FROM sdr_days WHERE offer_id = ?)')
    .get(offerId, offerId);
  return {
    cash: close.cash,
    closed: close.closed,
    calls: close.calls,
    showRate: close.showRate,
    closeRate: close.closeRateOnShows,
    dials: sdr.total,
    booked: sdr.booked || 0,
    firstDay: span?.first || null,
    lastDay: span?.last || null
  };
}

export function userProfile(username, viewer) {
  const u = db.prepare('SELECT id, username, name, first_name, last_name, bio, created_at, disabled FROM users WHERE username = ?').get(String(username).toLowerCase().replace(/^@/, ''));
  if (!u || u.disabled) return null;
  const me = Number(viewer.id);
  const self = u.id === me;
  const full = self || !!viewer.isAdmin; // sees private offers too
  const teammate = !self && shares(u.id, me);
  const showName = self || teammate || !!viewer.isAdmin;
  const p = profileOf(u.id);
  const name = showName ? (u.first_name ? `${u.first_name} ${u.last_name}`.trim() : u.name) : '';

  const offers = db
    .prepare(`SELECT id, name, industry, roles, archived, archived_at, is_public, created_at FROM offers WHERE user_id = ? ${full ? '' : 'AND is_public = 1'} ORDER BY created_at`)
    .all(u.id)
    .map((o) => ({
      id: o.id,
      name: o.name,
      industry: o.industry,
      roles: String(o.roles || '').split(',').filter(Boolean),
      archived: !!o.archived,
      archivedAt: o.archived_at,
      isPublic: !!o.is_public,
      createdAt: o.created_at,
      stats: offerStats(o.id)
    }));
  // career-wide: every offer shown (for anyone else, the public ones)
  const pub = offers.filter((o) => o.isPublic);
  const career = (list) => {
    const ids = list.map((o) => o.id);
    if (!ids.length) return null;
    const q = `(${ids.map(() => '?').join(',')})`;
    const close = closeSummary(db.prepare(`SELECT * FROM close_days WHERE offer_id IN ${q}`).all(...ids));
    const sdr = sdrSummary(db.prepare(`SELECT * FROM sdr_days WHERE offer_id IN ${q}`).all(...ids));
    return { offers: ids.length, cash: close.cash, closed: close.closed, calls: close.calls, showRate: close.showRate, closeRate: close.closeRateOnShows, dials: sdr.total, booked: sdr.booked || 0 };
  };

  // offer history: started and archived, newest first
  const history = [];
  for (const o of offers) {
    history.push({ at: o.createdAt, kind: 'started', offer: o.name, offerId: o.id });
    if (o.archivedAt) history.push({ at: o.archivedAt, kind: 'archived', offer: o.name, offerId: o.id });
  }
  history.sort((a, b) => (a.at < b.at ? 1 : -1));

  // posts: in the teams the viewer shares with them (all of theirs, on your own profile)
  const posts = db
    .prepare(
      `SELECT p.id, p.text, p.created_at, p.team_id, t.name AS team,
              (SELECT count(*) FROM team_post_likes l WHERE l.post_id = p.id) AS likes,
              (SELECT count(*) FROM team_post_comments c WHERE c.post_id = p.id) AS comments
         FROM team_posts p JOIN teams t ON t.id = p.team_id
        WHERE p.user_id = ? AND (? OR p.team_id IN (SELECT team_id FROM team_members WHERE user_id = ?))
        ORDER BY p.created_at DESC LIMIT 30`
    )
    .all(u.id, self ? 1 : 0, me);
  const teams = self
    ? []
    : db.prepare('SELECT t.id, t.name FROM teams t JOIN team_members x ON x.team_id = t.id AND x.user_id = ? JOIN team_members y ON y.team_id = t.id AND y.user_id = ? ORDER BY t.name').all(u.id, me);

  return {
    user: {
      username: u.username,
      name,
      bio: p?.bio || '',
      joined: u.created_at,
      // the picture; the initials come from the username for people who can't see the name
      avatar: { ...p, name: name || u.username }
    },
    self,
    teammate,
    sharedTeams: teams,
    offers,
    career: { public: career(pub), all: full ? career(offers) : null },
    history,
    posts
  };
}
