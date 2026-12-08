import { db, now } from '../db/index.js';

/**
 * Append-only audit trail for security-relevant and accountability-relevant actions.
 * Never throws: auditing must not break the request it describes.
 */
export async function audit({ req, actor, actorType, action, targetType = null, targetId = null, meta = null }) {
  try {
    const a = actor || req?.admin || req?.user || null;
    const type = actorType || (req?.admin ? 'admin' : a ? 'user' : 'system');
    await db('audit_logs').insert({
      actor_type: type,
      actor_id: a?.id ?? null,
      actor_label: a ? `${a.name || ''} <${a.email || ''}>`.slice(0, 190) : null,
      action,
      target_type: targetType,
      target_id: targetId,
      meta: meta ? JSON.stringify(meta).slice(0, 4000) : null,
      ip: req ? (req.ip || '').slice(0, 64) : null,
      created_at: now(),
    });
  } catch (e) {
    console.error('audit failed', e.message);
  }
}
