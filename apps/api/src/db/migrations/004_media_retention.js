/** 004 — record when an exam's student media was purged (results released). */
export const name = '004_media_retention';

export async function up(knex) {
  await knex.schema.alterTable('exams', (t) => {
    t.bigInteger('media_purged_at');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('exams', (t) => t.dropColumn('media_purged_at'));
}
