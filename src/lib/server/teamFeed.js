import { db } from './db.js';
import { profileOf } from './profile.js';
import { teamCalls } from './callShare.js';
import './teams.js'; // makes team_reads
import { allMeetings } from './teamMeetings.js';

/**
 * A team's timeline: posts members write (with likes and comments) and calls put up for review, newest
 * first. What's newer than when you last caught up (and not yours) counts on the Teams bubble until you
 * press Acknowledge all. Posts are plain text.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS team_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS team_posts_team ON team_posts(team_id, created_at);
CREATE TABLE IF NOT EXISTS team_post_likes (
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS team_post_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS team_post_comments_post ON team_post_comments(post_id);`);

const now = () => new Date().toISOString();
const role = (teamId, userId) => db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId))?.role;
const manages = (teamId, userId) => ['owner', 'admin'].includes(role(teamId, userId));
const clean = (t, max) => {
  const v = String(t || '').replace(/\r/g, '').trim().slice(0, max);
  if (!v) throw new Error('Write something first');
  return v;
};
const seenAt = (teamId, userId) => db.prepare('SELECT seen_at FROM team_reads WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId))?.seen_at || '';

/** The timeline for a member: posts (with likes and comments) and calls up for review, newest first. */
export function teamFeed(teamId, userId, limit = 60) {
  const seen = seenAt(teamId, userId);
  const author = new Map();
  const who = (id) => (author.has(id) ? author.get(id) : (author.set(id, profileOf(id) || { username: 'Someone', name: '' }), author.get(id)));
  const posts = db.prepare('SELECT * FROM team_posts WHERE team_id = ? ORDER BY created_at DESC LIMIT ?').all(Number(teamId), limit);
  const likes = db.prepare('SELECT user_id FROM team_post_likes WHERE post_id = ?');
  const comments = db.prepare('SELECT * FROM team_post_comments WHERE post_id = ? ORDER BY created_at');
  const canMod = manages(teamId, userId);
  const items = posts.map((p) => {
    const ls = likes.all(p.id).map((r) => r.user_id);
    return {
      kind: 'post',
      id: p.id,
      at: p.created_at,
      author: who(p.user_id),
      mine: p.user_id === Number(userId),
      text: p.text,
      likes: ls.length,
      liked: ls.includes(Number(userId)),
      canDelete: p.user_id === Number(userId) || canMod,
      isNew: p.user_id !== Number(userId) && p.created_at > seen,
      comments: comments.all(p.id).map((c) => ({ id: c.id, at: c.created_at, author: who(c.user_id), text: c.text, canDelete: c.user_id === Number(userId) || canMod }))
    };
  });
  for (const r of teamCalls(teamId))
    items.push({ kind: 'review', id: `call-${r.callId}`, at: r.nominatedAt, author: who(r.ownerId), call: r, isNew: r.ownerId !== Number(userId) && r.nominatedAt > seen });
  for (const m of allMeetings(teamId, userId))
    items.push({ kind: 'meeting', id: `meeting-${m.id}`, at: m.createdAt, author: who(m.organiserId), meeting: m, isNew: m.organiserId !== Number(userId) && m.createdAt > seen });
  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit);
}

export function addPost(teamId, userId, text) {
  return db.prepare('INSERT INTO team_posts(team_id, user_id, text, created_at) VALUES(?, ?, ?, ?)').run(Number(teamId), Number(userId), clean(text, 2000), now()).lastInsertRowid;
}
const postIn = (teamId, postId) => db.prepare('SELECT * FROM team_posts WHERE id = ? AND team_id = ?').get(Number(postId), Number(teamId));
function mustPost(teamId, postId) {
  const p = postIn(teamId, postId);
  if (!p) throw new Error('That post is gone');
  return p;
}
export function deletePost(teamId, userId, postId) {
  const p = mustPost(teamId, postId);
  if (p.user_id !== Number(userId) && !manages(teamId, userId)) throw new Error('You can only delete your own posts');
  db.transaction(() => {
    db.prepare('DELETE FROM team_post_likes WHERE post_id = ?').run(p.id);
    db.prepare('DELETE FROM team_post_comments WHERE post_id = ?').run(p.id);
    db.prepare('DELETE FROM team_posts WHERE id = ?').run(p.id);
  })();
}
export function toggleLike(teamId, userId, postId) {
  const p = mustPost(teamId, postId);
  const had = db.prepare('DELETE FROM team_post_likes WHERE post_id = ? AND user_id = ?').run(p.id, Number(userId)).changes;
  if (!had) db.prepare('INSERT OR IGNORE INTO team_post_likes(post_id, user_id) VALUES(?, ?)').run(p.id, Number(userId));
  return !had;
}
export function addComment(teamId, userId, postId, text) {
  const p = mustPost(teamId, postId);
  return db.prepare('INSERT INTO team_post_comments(post_id, user_id, text, created_at) VALUES(?, ?, ?, ?)').run(p.id, Number(userId), clean(text, 1000), now()).lastInsertRowid;
}
export function deleteComment(teamId, userId, commentId) {
  const c = db.prepare('SELECT c.* FROM team_post_comments c JOIN team_posts p ON p.id = c.post_id WHERE c.id = ? AND p.team_id = ?').get(Number(commentId), Number(teamId));
  if (!c) throw new Error('That comment is gone');
  if (c.user_id !== Number(userId) && !manages(teamId, userId)) throw new Error('You can only delete your own comments');
  db.prepare('DELETE FROM team_post_comments WHERE id = ?').run(c.id);
}

/** Acknowledge all: everything on the team's timeline up to now is caught up on. */
export function markSeen(teamId, userId) {
  db.prepare('INSERT INTO team_reads(team_id, user_id, seen_at) VALUES(?, ?, ?) ON CONFLICT(team_id, user_id) DO UPDATE SET seen_at = excluded.seen_at').run(Number(teamId), Number(userId), now());
}

/** What's new for you across your teams (posts and calls up for review by others), per team and in all. */
export function unreadTeams(userId) {
  const rows = db
    .prepare(
      `SELECT m.team_id,
              (SELECT count(*) FROM team_posts p WHERE p.team_id = m.team_id AND p.user_id != m.user_id AND p.created_at > COALESCE(r.seen_at, '')) +
              (SELECT count(*) FROM team_calls c WHERE c.team_id = m.team_id AND c.user_id != m.user_id AND c.created_at > COALESCE(r.seen_at, '')) +
              (SELECT count(*) FROM team_meetings x WHERE x.team_id = m.team_id AND x.user_id != m.user_id AND x.created_at > COALESCE(r.seen_at, '')) AS n
         FROM team_members m LEFT JOIN team_reads r ON r.team_id = m.team_id AND r.user_id = m.user_id
        WHERE m.user_id = ?`
    )
    .all(Number(userId));
  const byTeam = Object.fromEntries(rows.filter((r) => r.n).map((r) => [r.team_id, r.n]));
  return { total: rows.reduce((a, r) => a + r.n, 0), byTeam };
}

/** A team is deleted: its timeline goes with it. */
export function forgetTeamFeed(teamId) {
  const ids = db.prepare('SELECT id FROM team_posts WHERE team_id = ?').all(Number(teamId)).map((r) => r.id);
  for (const id of ids) {
    db.prepare('DELETE FROM team_post_likes WHERE post_id = ?').run(id);
    db.prepare('DELETE FROM team_post_comments WHERE post_id = ?').run(id);
  }
  db.prepare('DELETE FROM team_posts WHERE team_id = ?').run(Number(teamId));
}
