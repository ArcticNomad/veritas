/**
 * 005 — calmer exams at scale:
 *  - flag notes: students explain a flag during the exam instead of opening a live appeal
 *  - flag review: teachers dismiss/uphold flags (singly or in bulk) with a reply
 *  - help requests: one channel for "I need help" during an exam (no student-initiated calls)
 *  - announcements: broadcast to everyone writing an exam
 *  - saved replies: reusable answers for notes, help requests and appeals
 */
export const name = '005_exam_comms';

export async function up(knex) {
  await knex.schema.alterTable('flags', (t) => {
    t.text('student_note');
    t.bigInteger('note_at');
    t.text('review_note');
    t.integer('reviewed_by');
    t.bigInteger('reviewed_at');
  });

  await knex.schema.createTable('help_requests', (t) => {
    t.increments('id').primary();
    t.integer('attempt_id').notNullable().references('attempts.id').onDelete('CASCADE');
    t.integer('exam_id').notNullable().references('exams.id').onDelete('CASCADE');
    t.integer('student_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('category', 20).notNullable(); // technical | question | other
    t.text('message').notNullable();
    t.string('status', 16).notNullable().defaultTo('open'); // open | answered | closed
    t.text('reply');
    t.integer('replied_by');
    t.bigInteger('created_at').notNullable();
    t.bigInteger('answered_at');
    t.index(['exam_id', 'status']);
    t.index(['attempt_id']);
  });

  await knex.schema.createTable('announcements', (t) => {
    t.increments('id').primary();
    t.integer('exam_id').notNullable().references('exams.id').onDelete('CASCADE');
    t.integer('teacher_id').notNullable().references('users.id').onDelete('CASCADE');
    t.text('message').notNullable();
    t.bigInteger('created_at').notNullable();
    t.index(['exam_id']);
  });

  await knex.schema.createTable('saved_replies', (t) => {
    t.increments('id').primary();
    t.integer('teacher_id').notNullable().references('users.id').onDelete('CASCADE');
    t.text('body').notNullable();
    t.bigInteger('created_at').notNullable();
    t.index(['teacher_id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('saved_replies');
  await knex.schema.dropTableIfExists('announcements');
  await knex.schema.dropTableIfExists('help_requests');
  await knex.schema.alterTable('flags', (t) => {
    for (const c of ['student_note', 'note_at', 'review_note', 'reviewed_by', 'reviewed_at']) t.dropColumn(c);
  });
}
