/** 001 — original schema (courses, exams, attempts, flags, appeals, notifications). */
export const name = '001_initial';

export async function up(knex) {

  await knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.string('name', 120).notNullable();
    t.string('email', 190).notNullable().unique();
    t.string('password_hash', 200).notNullable();
    t.string('role', 16).notNullable(); // teacher | student
    t.string('institution', 190);
    t.bigInteger('created_at').notNullable();
  });

  await knex.schema.createTable('courses', (t) => {
    t.increments('id').primary();
    t.integer('teacher_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('title', 190).notNullable();
    t.string('code', 40);
    t.string('join_code', 16).notNullable().unique();
    t.bigInteger('created_at').notNullable();
    t.index(['teacher_id']);
  });

  await knex.schema.createTable('enrollments', (t) => {
    t.integer('course_id').notNullable().references('courses.id').onDelete('CASCADE');
    t.integer('student_id').notNullable().references('users.id').onDelete('CASCADE');
    t.bigInteger('created_at').notNullable();
    t.primary(['course_id', 'student_id']);
    t.index(['student_id']);
  });

  await knex.schema.createTable('exams', (t) => {
    t.increments('id').primary();
    t.integer('course_id').notNullable().references('courses.id').onDelete('CASCADE');
    t.string('title', 190).notNullable();
    t.text('instructions');
    t.string('mode', 16).notNullable().defaultTo('online'); // online | paper
    t.string('status', 16).notNullable().defaultTo('draft'); // draft | published | closed
    t.string('detection_mode', 16).notNullable().defaultTo('manual'); // auto | manual
    t.bigInteger('start_at');
    t.bigInteger('end_at');
    t.integer('duration_min').notNullable().defaultTo(60);
    t.integer('upload_grace_min').notNullable().defaultTo(10);
    t.string('pdf_path', 300);
    t.string('pdf_name', 190);
    t.text('settings'); // JSON proctoring settings
    t.boolean('results_published').notNullable().defaultTo(false);
    t.bigInteger('created_at').notNullable();
    t.index(['course_id']);
  });

  await knex.schema.createTable('questions', (t) => {
    t.increments('id').primary();
    t.integer('exam_id').notNullable().references('exams.id').onDelete('CASCADE');
    t.integer('position').notNullable();
    t.string('type', 16).notNullable(); // mcq | short | long
    t.text('text').notNullable();
    t.text('options'); // JSON string[]
    t.integer('correct_option');
    t.float('marks').notNullable().defaultTo(1);
    t.text('detect_meta'); // JSON {confidence, reason}
    t.index(['exam_id']);
  });

  await knex.schema.createTable('attempts', (t) => {
    t.increments('id').primary();
    t.integer('exam_id').notNullable().references('exams.id').onDelete('CASCADE');
    t.integer('student_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('status', 20).notNullable().defaultTo('in_progress'); // in_progress | uploading | submitted | terminated
    t.bigInteger('started_at').notNullable();
    t.bigInteger('deadline_at').notNullable();
    t.bigInteger('writing_ended_at');
    t.bigInteger('submitted_at');
    t.bigInteger('last_seen_at');
    t.float('total_score');
    t.boolean('graded').notNullable().defaultTo(false);
    t.text('feedback');
    t.text('end_reason');
    t.unique(['exam_id', 'student_id']);
    t.index(['exam_id']);
  });

  await knex.schema.createTable('answers', (t) => {
    t.increments('id').primary();
    t.integer('attempt_id').notNullable().references('attempts.id').onDelete('CASCADE');
    t.integer('question_id').notNullable().references('questions.id').onDelete('CASCADE');
    t.text('response');
    t.integer('selected_option');
    t.float('score');
    t.text('feedback');
    t.bigInteger('updated_at').notNullable();
    t.unique(['attempt_id', 'question_id']);
  });

  await knex.schema.createTable('scans', (t) => {
    t.increments('id').primary();
    t.integer('attempt_id').notNullable().references('attempts.id').onDelete('CASCADE');
    t.string('path', 300).notNullable();
    t.string('original_name', 190);
    t.string('mime', 80);
    t.integer('size');
    t.bigInteger('created_at').notNullable();
    t.index(['attempt_id']);
  });

  await knex.schema.createTable('flags', (t) => {
    t.increments('id').primary();
    t.integer('attempt_id').notNullable().references('attempts.id').onDelete('CASCADE');
    t.string('type', 40).notNullable();
    t.string('severity', 10).notNullable(); // low | medium | high
    t.text('explanation').notNullable();
    t.float('confidence');
    t.text('details'); // JSON
    t.integer('occurrence').notNullable().defaultTo(1);
    t.boolean('repeated').notNullable().defaultTo(false);
    t.string('snapshot_path', 300);
    t.string('status', 16).notNullable().defaultTo('open'); // open | appealed | dismissed | upheld
    t.bigInteger('occurred_at').notNullable();
    t.index(['attempt_id']);
  });

  await knex.schema.createTable('appeals', (t) => {
    t.increments('id').primary();
    t.integer('flag_id').notNullable().references('flags.id').onDelete('CASCADE');
    t.integer('attempt_id').notNullable().references('attempts.id').onDelete('CASCADE');
    t.integer('student_id').notNullable().references('users.id').onDelete('CASCADE');
    t.text('reason').notNullable();
    t.string('status', 16).notNullable().defaultTo('open'); // open | accepted | rejected
    t.text('resolution_note');
    t.integer('resolved_by');
    t.bigInteger('created_at').notNullable();
    t.bigInteger('resolved_at');
    t.unique(['flag_id']);
    t.index(['attempt_id']);
  });

  await knex.schema.createTable('appeal_messages', (t) => {
    t.increments('id').primary();
    t.integer('appeal_id').notNullable().references('appeals.id').onDelete('CASCADE');
    t.integer('sender_id').notNullable().references('users.id').onDelete('CASCADE');
    t.text('body').notNullable();
    t.string('kind', 16).notNullable().defaultTo('text'); // text | system
    t.bigInteger('created_at').notNullable();
    t.index(['appeal_id']);
  });

  await knex.schema.createTable('notifications', (t) => {
    t.increments('id').primary();
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('type', 40).notNullable();
    t.string('title', 190).notNullable();
    t.text('body');
    t.string('link', 300);
    t.bigInteger('read_at');
    t.bigInteger('created_at').notNullable();
    t.index(['user_id']);
  });
}

export async function down(knex) {
  for (const t of ['notifications', 'appeal_messages', 'appeals', 'flags', 'scans', 'answers', 'attempts', 'questions', 'exams', 'enrollments', 'courses', 'users']) {
    await knex.schema.dropTableIfExists(t);
  }
}
