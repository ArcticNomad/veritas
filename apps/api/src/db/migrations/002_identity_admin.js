/** 002 — account status, face identity, admins, audit log, heartbeat watchdog. */
export const name = '002_identity_admin';

export async function up(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.string('status', 16).notNullable().defaultTo('active'); // active | pending | suspended
    t.string('reg_no', 40); // student registration number, e.g. FA23-BCS-096
    t.bigInteger('last_login_at');
    t.integer('token_version').notNullable().defaultTo(0); // bump to revoke all sessions
    t.index(['role', 'status']);
  });

  // One active face profile per student. Photos are AES-256-GCM encrypted on disk.
  await knex.schema.createTable('face_profiles', (t) => {
    t.increments('id').primary();
    t.integer('user_id').notNullable().unique().references('users.id').onDelete('CASCADE');
    t.text('descriptor').notNullable(); // JSON float[128], mean of enrollment shots
    t.text('descriptors').notNullable(); // JSON float[128][] per shot
    t.text('photo_paths').notNullable(); // JSON string[] (encrypted files)
    t.float('quality'); // mean detection score
    t.string('model', 40).notNullable();
    t.bigInteger('created_at').notNullable();
  });

  await knex.schema.createTable('face_reenroll_requests', (t) => {
    t.increments('id').primary();
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.text('reason').notNullable();
    t.string('status', 16).notNullable().defaultTo('pending'); // pending | approved | rejected
    t.integer('decided_by');
    t.text('decision_note');
    t.bigInteger('created_at').notNullable();
    t.bigInteger('decided_at');
    t.index(['status']);
  });

  // Every face comparison: exam-start checks and periodic in-exam checks.
  await knex.schema.createTable('identity_checks', (t) => {
    t.increments('id').primary();
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.integer('exam_id').references('exams.id').onDelete('CASCADE');
    t.integer('attempt_id').references('attempts.id').onDelete('CASCADE');
    t.string('kind', 16).notNullable(); // start | periodic
    t.string('result', 16).notNullable(); // match | mismatch | no_face | multiple_faces
    t.float('distance');
    t.float('threshold');
    t.float('detection_score');
    t.string('photo_path', 300); // encrypted, kept for start checks and mismatches
    t.boolean('liveness_passed');
    t.bigInteger('created_at').notNullable();
    t.index(['user_id', 'exam_id']);
    t.index(['attempt_id']);
  });

  await knex.schema.alterTable('attempts', (t) => {
    t.string('identity_status', 16).notNullable().defaultTo('not_required');
    t.integer('identity_check_id');
    t.bigInteger('monitor_gap_flagged_at');
  });

  // Admins are a separate principal from users: separate table, cookie, JWT secret and origin.
  await knex.schema.createTable('admins', (t) => {
    t.increments('id').primary();
    t.string('name', 120).notNullable();
    t.string('email', 190).notNullable().unique();
    t.string('password_hash', 200).notNullable();
    t.text('totp_secret'); // encrypted
    t.boolean('totp_enabled').notNullable().defaultTo(false);
    t.integer('token_version').notNullable().defaultTo(0);
    t.boolean('active').notNullable().defaultTo(true);
    t.bigInteger('last_login_at');
    t.bigInteger('created_at').notNullable();
  });

  await knex.schema.createTable('audit_logs', (t) => {
    t.increments('id').primary();
    t.string('actor_type', 16).notNullable(); // user | admin | system
    t.integer('actor_id');
    t.string('actor_label', 190);
    t.string('action', 60).notNullable();
    t.string('target_type', 30);
    t.integer('target_id');
    t.text('meta'); // JSON
    t.string('ip', 64);
    t.bigInteger('created_at').notNullable();
    t.index(['action']);
    t.index(['created_at']);
    t.index(['target_type', 'target_id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('audit_logs');
  await knex.schema.dropTableIfExists('admins');
  await knex.schema.alterTable('attempts', (t) => {
    t.dropColumn('identity_status');
    t.dropColumn('identity_check_id');
    t.dropColumn('monitor_gap_flagged_at');
  });
  await knex.schema.dropTableIfExists('identity_checks');
  await knex.schema.dropTableIfExists('face_reenroll_requests');
  await knex.schema.dropTableIfExists('face_profiles');
  await knex.schema.alterTable('users', (t) => {
    t.dropIndex(['role', 'status']);
    t.dropColumn('status');
    t.dropColumn('reg_no');
    t.dropColumn('last_login_at');
    t.dropColumn('token_version');
  });
}
