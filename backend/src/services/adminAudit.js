'use strict';
const fb = require('../config/firebase');
const { adminRoles } = require('../utils/adminRoles');
const { Logger } = require('../utils/logger');

/** Append-only adminAuditLog. Never blocks the action it records. */
async function auditAdmin(actor, action, details = {}) {
  try {
    await fb.db.collection('adminAuditLog').add({
      actorUid: actor?.uid || null,
      actorEmail: actor?.email || null,
      actorRoles: actor ? adminRoles(actor) : [],
      action,
      ...details,
      createdAt: fb.FieldValue.serverTimestamp(),
    });
  } catch (err) { Logger.warn(`admin audit write failed (${action}): ${err.message}`); }
}
module.exports = { auditAdmin };
