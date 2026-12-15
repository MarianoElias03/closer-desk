import { json, error } from '@sveltejs/kit';
import { addPost, deletePost, toggleLike, addComment, deleteComment, markSeen } from '$lib/server/teamFeed.js';
import { allow } from '$lib/server/auth.js';

// The team's timeline (the guard has checked you're a member; which post or comment is checked inside).
// POST { action: 'post', text } | { action: 'like', postId } | { action: 'comment', postId, text }
//      | { action: 'delete-post', postId } | { action: 'delete-comment', commentId } | { action: 'seen' }
export async function POST({ params, request, locals }) {
  const me = locals.dataUserId;
  const id = Number(params.id);
  const b = await request.json().catch(() => ({}));
  if (['post', 'comment'].includes(b.action) && !allow(`feed:${me}`, 30, 10 * 60e3)) error(429, 'Slow down a little: too many posts for now.');
  try {
    switch (b.action) {
      case 'post':
        return json({ id: addPost(id, me, b.text) });
      case 'like':
        return json({ liked: toggleLike(id, me, b.postId) });
      case 'comment':
        return json({ id: addComment(id, me, b.postId, b.text) });
      case 'delete-post':
        deletePost(id, me, b.postId);
        return json({ ok: true });
      case 'delete-comment':
        deleteComment(id, me, b.commentId);
        return json({ ok: true });
      case 'seen':
        markSeen(id, me);
        return json({ ok: true });
      default:
        error(400, 'Unknown action');
    }
  } catch (e) {
    if (e?.status) throw e;
    error(400, e.message);
  }
}
