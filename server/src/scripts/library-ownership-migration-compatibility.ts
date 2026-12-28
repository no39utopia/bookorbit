import type { MigrationMeta } from 'drizzle-orm/migrator';
import type { PoolClient } from 'pg';

const LEGACY_HASH = '8fa2aadb06015baffe9406307ad7744c2c6f24a025172d0ee6ce6c451f874ee2';
const LEGACY_TIMESTAMP = 1795251122462;
const SHARED_BASE_INDEX = 144;
/**
 * Earlier fork builds shipped the same idempotent configuration-owner migration under numbers
 * upstream later claimed. Each entry is the exact ledger identity one of those builds recorded.
 * Its SQL differs from the current migration by a comment, so the hash is distinct and
 * reconcileMigrationLedgerTimestamps cannot re-date it to the current migration's timestamp
 * (which would hide upstream migrations recorded before it). When an upstream release claims the
 * current number again, renumber the migration, change its leading comment, and add the deployed
 * identity here.
 */
const SUPERSEDED_FORK_ENTRIES = [
  // Reconciled build (2026-11-21) as 0162; upstream: 0162_add_book_editions.
  { label: '0162', hash: 'ab22581ff79c832ca14c8be965355bb6eea0e02c49fe78d2ed4903442f54dc44', timestamp: 1795258159913 },
  // v3.11.0 build (2026-12-04) as 0179; upstream: 0179_add_book_generation_bulk_runs.
  { label: '0179', hash: '040cbdb76fcf860dd25e600fa0fe867233d0bdb610fc135eac0f0a584870abde', timestamp: 1796404969647 },
  // v3.12.0 builds (deployed 2026-12-06 to 2026-12-13) as 0180; upstream: 0180_add_read_aloud_audio_source_map.
  { label: '0180', hash: 'acf871c98ceb49ec082b6df436137e187f10a5dbfd0b6b9319a77a4d706e149c', timestamp: 1796574331777 },
  // v3.13.0 build (deployed 2026-12-20) as 0185; upstream: 0185_add_audiobook_up_next.
  { label: '0185', hash: 'fb210b8d50ab54a1b6eba4ae5fb12ee8553e7c1f0602be21d3d8e6075afa3cef', timestamp: 1797757656527 },
] as const;

const CONFIGURATION_OWNER_SHAPE_SQL = `
  SELECT EXISTS (
    SELECT 1
    FROM pg_attribute owner_column
    JOIN pg_constraint fk ON fk.conrelid = owner_column.attrelid AND fk.conkey = ARRAY[owner_column.attnum]
    JOIN pg_attribute user_id ON user_id.attrelid = fk.confrelid AND fk.confkey = ARRAY[user_id.attnum]
    WHERE owner_column.attrelid = 'public.libraries'::regclass
      AND owner_column.attname = 'configuration_owner_id' AND NOT owner_column.attisdropped
      AND owner_column.atttypid = 'integer'::regtype AND NOT owner_column.attnotnull AND NOT owner_column.atthasdef
      AND fk.conname = 'libraries_configuration_owner_id_users_id_fk' AND fk.contype = 'f'
      AND fk.convalidated AND fk.confdeltype = 'n' AND fk.confupdtype = 'a'
      AND fk.confrelid = 'public.users'::regclass AND user_id.attname = 'id'
  ) AS valid
`;

/**
 * The fork briefly used 0145 for the configuration-owner column. Its recorded timestamp is
 * newer than the upstream migrations that precede 0162. Remove just that exact recorded identity
 * after validating the database. Migration 0194 will recognize and preserve the existing column.
 */
export async function prepareLegacyLibraryOwnership(client: PoolClient, migrations: MigrationMeta[]): Promise<void> {
  await client.query('BEGIN');
  try {
    const table = await client.query<{ exists: boolean }>("SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS exists");
    if (table.rows[0]?.exists) {
      const { rows } = await client.query<{ hash: string; timestamp: string }>(
        'SELECT hash, created_at::text AS timestamp FROM drizzle.__drizzle_migrations ORDER BY created_at FOR UPDATE',
      );
      for (const entry of SUPERSEDED_FORK_ENTRIES) {
        const recorded = rows.filter(({ hash }) => hash === entry.hash);
        if (recorded.length === 0) continue;
        if (recorded.length !== 1 || Number(recorded[0].timestamp) !== entry.timestamp) {
          throw new Error(`Unexpected fork ${entry.label} library configuration-owner migration identity`);
        }
        const shape = await client.query<{ valid: boolean }>(CONFIGURATION_OWNER_SHAPE_SQL);
        if (!shape.rows[0]?.valid) throw new Error(`Fork ${entry.label} library configuration-owner ledger entry does not match the schema`);
        await client.query('DELETE FROM drizzle.__drizzle_migrations WHERE hash = $1 AND created_at = $2', [entry.hash, entry.timestamp]);
        console.log(`[db.library_configuration_owner] Fork ${entry.label} entry will be represented by migration 0194`);
      }
      const legacy = rows.filter(({ hash }) => hash === LEGACY_HASH);
      if (legacy.length > 0) {
        if (legacy.length !== 1 || Number(legacy[0].timestamp) !== LEGACY_TIMESTAMP) {
          throw new Error('Unexpected original library configuration-owner migration identity');
        }
        const base = migrations[SHARED_BASE_INDEX];
        if (!base || !rows.some(({ hash }) => hash === base.hash)) {
          throw new Error('Cannot verify the shared migration base for original library configuration ownership');
        }
        const appliedSinceBase = rows.filter(({ hash, timestamp }) => hash !== LEGACY_HASH && Number(timestamp) > base.folderMillis);
        const expected = migrations.slice(SHARED_BASE_INDEX + 1, SHARED_BASE_INDEX + 1 + appliedSinceBase.length);
        if (
          appliedSinceBase.length !== expected.length ||
          appliedSinceBase.some(({ hash, timestamp }, index) => hash !== expected[index].hash || Number(timestamp) !== expected[index].folderMillis)
        ) {
          throw new Error('Unexpected migrations after the shared library configuration-owner base');
        }
        const shape = await client.query<{ valid: boolean }>(CONFIGURATION_OWNER_SHAPE_SQL);
        if (!shape.rows[0]?.valid) throw new Error('Original library configuration-owner ledger entry does not match the schema');
        await client.query('DELETE FROM drizzle.__drizzle_migrations WHERE hash = $1 AND created_at = $2', [LEGACY_HASH, LEGACY_TIMESTAMP]);
        console.log('[db.library_configuration_owner] Original fork migration will be represented by the unified migration');
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
