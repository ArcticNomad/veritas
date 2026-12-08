/**
 * Teaching tools: rubrics, question bank, practice exams, system checks,
 * reconnect grace + connection log.
 */
export const name = '003_teaching_tools';

export async function up(knex) {
  await knex.schema.alterTable('questions', (t) => {
    t.text('rubric'); // JSON { criteria: [{label, points}], comments: [string] }
  });

  await knex.schema.alterTable('exams', (t) => {
    t.boolean('is_practice').notNullable().defaultTo(false);
  });

  await knex.schema.alterTable('attempts', (t) => {
    t.integer('grace_used_ms').notNullable().defaultTo(0); // timer paused for lost connections, capped per exam
  });

  // connection log: one row per disconnect gap the server noticed
  await knex.schema.createTable('attempt_events', (t) => {
    t.increments('id').primary();
    t.integer('attempt_id').notNullable().references('attempts.id').onDelete('CASCADE');
    t.string('kind', 24).notNullable(); // disconnect
    t.bigInteger('started_at').notNullable();
    t.bigInteger('ended_at');
    t.integer('duration_ms');
    t.integer('credited_ms').notNullable().defaultTo(0); // time given back to the student
    t.text('details'); // JSON
    t.index(['attempt_id']);
  });

  await knex.schema.createTable('question_bank', (t) => {
    t.increments('id').primary();
    t.integer('teacher_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('type', 16).notNullable();
    t.text('text').notNullable();
    t.text('options');
    t.integer('correct_option');
    t.float('marks').notNullable().defaultTo(1);
    t.text('rubric');
    t.string('tags', 300);
    t.string('source', 300); // "Course · Exam" it was saved from
    t.bigInteger('created_at').notNullable();
    t.index(['teacher_id']);
  });

  // pre-exam readiness: camera, face, browser and network checks a student ran on their own
  await knex.schema.createTable('system_checks', (t) => {
    t.increments('id').primary();
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.boolean('passed').notNullable();
    t.text('results'); // JSON
    t.string('user_agent', 300);
    t.bigInteger('created_at').notNullable();
    t.index(['user_id']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('system_checks');
  await knex.schema.dropTableIfExists('question_bank');
  await knex.schema.dropTableIfExists('attempt_events');
  await knex.schema.alterTable('attempts', (t) => t.dropColumn('grace_used_ms'));
  await knex.schema.alterTable('exams', (t) => t.dropColumn('is_practice'));
  await knex.schema.alterTable('questions', (t) => t.dropColumn('rubric'));
}
