# SQL model and migration truth (AUDIT-007 / #2169)

## Current repository evidence

The active database schema is owned by checked-in Supabase migrations under
`apps/web/supabase/migrations/`. The shared-state SQLAlchemy tables are also declared
in `src/youtube_extension/services/shared_sql_state.py`: PostgreSQL requires their
migration, while local SQLite continues to create them with `metadata.create_all()`.

The legacy Alembic inventory from the original audit is not active in this tree. There
is no `alembic.ini` or `src/youtube_extension/backend/migrations/` directory.

## Active model to migration matrix

<!-- MIGRATION_TRUTH_MATRIX_START -->
```json
{
  "production_domains": [
    {
      "service": "apps/web studio ownership",
      "table": "studio_chats",
      "model_contract_file": "apps/web/src/lib/studio/chat-store.ts",
      "migration_file": "apps/web/supabase/migrations/20260912214530_create_private_studio_chat_ownership.sql",
      "columns": [
        "id",
        "owner_subject",
        "request_id",
        "request_hash",
        "v0_chat_id",
        "title",
        "pack_source_hash",
        "creation_state",
        "created_at",
        "updated_at"
      ],
      "rls": "enabled+forced",
      "tenant_boundary": "owner_subject + service_role access",
      "status": "reconciled"
    },
    {
      "service": "apps/web project workspace",
      "table": "projects",
      "model_contract_file": "apps/web/src/lib/projects/project-store.ts",
      "migration_file": "apps/web/supabase/migrations/20261127090000_create_projects.sql",
      "columns": [
        "id",
        "owner_subject",
        "source_hash",
        "source_url",
        "title",
        "visibility",
        "created_at",
        "updated_at"
      ],
      "rls": "enabled+forced",
      "tenant_boundary": "owner_subject + service_role access",
      "status": "reconciled"
    },
    {
      "service": "internal runtime shared SQL state",
      "table": "shared_sessions",
      "model_contract_file": "src/youtube_extension/services/shared_sql_state.py",
      "migration_file": "apps/web/supabase/migrations/20261109062000_create_service_role_shared_state_tables.sql",
      "columns": [
        "session_id",
        "payload",
        "version",
        "created_at",
        "updated_at"
      ],
      "rls": "enabled+forced",
      "tenant_boundary": "service_role access",
      "status": "reconciled"
    },
    {
      "service": "internal runtime shared SQL state",
      "table": "shared_timeline_events",
      "model_contract_file": "src/youtube_extension/services/shared_sql_state.py",
      "migration_file": "apps/web/supabase/migrations/20261109062000_create_service_role_shared_state_tables.sql",
      "columns": [
        "id",
        "session_id",
        "timestamp",
        "summary",
        "content"
      ],
      "rls": "enabled+forced",
      "tenant_boundary": "service_role access",
      "status": "reconciled"
    },
    {
      "service": "internal runtime shared SQL state",
      "table": "shared_a2a_messages",
      "model_contract_file": "src/youtube_extension/services/shared_sql_state.py",
      "migration_file": "apps/web/supabase/migrations/20261109062000_create_service_role_shared_state_tables.sql",
      "columns": [
        "id",
        "sender",
        "recipient",
        "conversation_id",
        "timestamp",
        "content"
      ],
      "rls": "enabled+forced",
      "tenant_boundary": "service_role access",
      "status": "reconciled"
    }
  ],
  "runtime_managed_domains": [
    {
      "service": "internal runtime shared SQL state",
      "table": "shared_sessions",
      "owner_file": "src/youtube_extension/services/shared_sql_state.py",
      "columns": [
        "session_id",
        "payload",
        "version",
        "created_at",
        "updated_at"
      ],
      "migration_strategy": "supabase_migration_postgres_sqlite_create_all",
      "production_applicability": "production_reachable_via_database_url",
      "status": "migrated"
    },
    {
      "service": "internal runtime shared SQL state",
      "table": "shared_timeline_events",
      "owner_file": "src/youtube_extension/services/shared_sql_state.py",
      "columns": [
        "id",
        "session_id",
        "timestamp",
        "summary",
        "content"
      ],
      "migration_strategy": "supabase_migration_postgres_sqlite_create_all",
      "production_applicability": "production_reachable_via_database_url",
      "status": "migrated"
    },
    {
      "service": "internal runtime shared SQL state",
      "table": "shared_a2a_messages",
      "owner_file": "src/youtube_extension/services/shared_sql_state.py",
      "columns": [
        "id",
        "sender",
        "recipient",
        "conversation_id",
        "timestamp",
        "content"
      ],
      "migration_strategy": "supabase_migration_postgres_sqlite_create_all",
      "production_applicability": "production_reachable_via_database_url",
      "status": "migrated"
    }
  ],
  "alembic_status": {
    "state": "retired",
    "note": "The original audit's Alembic revisions are absent; checked-in Supabase migrations are the active schema history."
  }
}
```
<!-- MIGRATION_TRUTH_MATRIX_END -->

## Schema ownership and drift guards

- **PostgreSQL / Supabase:** the checked-in shared-state migration owns the schema.
  `SharedSQLStateStore` does not run `metadata.create_all()` against PostgreSQL. It
  validates the tables, columns, RLS, effective client and server privileges, role
  attributes, schema, and serial sequences. Incomplete or insecure schemas raise
  `SharedStateSchemaError` naming the required migration; tables created by an older
  `create_all()` path do not pass merely because their columns exist.
- **SQLite:** `metadata.create_all()` remains enabled for local use and tests.
- Applying the shared-state migration is idempotent and can harden existing tables
  without changing their data. It must still be applied deliberately before deploying
  code that requires it.
- `AgentOrchestrator` may degrade to its in-memory A2A log when optional shared-store
  initialization raises a SQLAlchemy error. The session orchestration manager fails
  loudly instead.
- `tests/unit/test_schema_inventory.py` checks the machine-readable inventory and
  shared-state migration against the SQLAlchemy definitions. The migration-truth
  matrix test checks ordered migration coverage for `studio_chats` and `projects`, and
  checks the shared-state Python table definitions against their PostgreSQL migration
  and SQLite creation strategy.

## RLS and tenant strategy

`studio_chats` and `projects` use `owner_subject` filtering, forced RLS, and
`service_role` access. Their ownership uniqueness constraints are respectively
`(owner_subject, request_id)` and `(owner_subject, source_hash)`. The optional
`studio_chats.project_id` relationship remains deferred.

The shared-state tables are server-only: RLS is enabled and forced, there are no
policies, privileges are revoked from `public`, `anon`, and `authenticated`, and CRUD
is granted to `service_role`; the serial sequences grant only `usage, select`.
PostgreSQL startup validation checks the effective security state, including inherited
ACLs and role attributes. The connecting server role must have `BYPASSRLS`; membership
does not inherit that attribute.

## Not yet reconciled

- `supabase/supabase_setup.sql` (projects, chats, files, media, mcp_logs, nods_page,
  nods_page_section) is a Docker init script, not a migration. Its RLS is enabled but
  not forced and it includes owner/authenticated policies; it needs a separate
  migrate-or-retire decision.
- `infrastructure/database/query_optimization.sql` defines
  `video_processing_results`, `api_usage_optimized`, and
  `performance_metrics_optimized`; it is an unmanaged script with no application
  model or migration. `infrastructure/database/index_analysis.py` inspects
  `video_processing_results` and `performance_metrics_optimized`.
- `supabase/setup_mcp_db.js` attempts to create `mcp_contexts`; it has no checked-in
  migration or RLS.
- `src/integration/supabase_db.py` emits `profiles` and `subscriptions` as templates
  for generated apps, outside EventRelay's own schema.
- The Supabase CLI config is `supabase/config.toml` (project
  `nsfrhirwsjqwhagtuaxx`), while migrations are in `apps/web/supabase/migrations/`.
  Applying them remains a deliberate human step until the paths are aligned.

## Plain PostgreSQL prerequisites

Supabase supplies `anon`, `authenticated`, and `service_role`. Before applying the
shared-state migration to plain PostgreSQL, an administrator must inspect and provision
the required roles if absent:

```sql
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
GRANT USAGE ON SCHEMA public TO service_role;
```

Apply the migration as the database owner or administrator. The server must connect
with a suitable `BYPASSRLS` role that receives the `service_role` object grants, or as
an appropriately configured `service_role` login. Do not replace existing roles
without inspecting them; configure login credentials through secret management.
Client-facing roles must not have `BYPASSRLS` or membership in privileged server roles.
No application startup path creates roles or applies migrations.

## Deployment and acceptance

Applying migrations to the live Supabase project is a human step; this repository does
not apply them automatically. Before applying
`20261109062000_create_service_role_shared_state_tables.sql`, check whether deployed
services already created the tables with the old `create_all()` behavior. The migration
hardens them in place, but this documentation does not claim that it has been applied
to production.

`scripts/testing/verify_shared_state_postgres.py` starts a disposable local PostgreSQL
cluster, refuses IP listeners, and tests legacy schemas, RLS/ACL and role failures,
server-role writes, fresh-store reads, and hostile `search_path` handling. It does not
read deployment database environment variables. All 13 cases passed on PostgreSQL
16.2 in the isolated GitHub runner at source head
`190fc17f7b38a19978094e08aaf3deac5f745c59`:
[acceptance run](https://github.com/groupthinking/EventRelay/actions/runs/43347589645/job/131630572786).
The runner stopped and deleted its temporary cluster. This is disposable acceptance,
not production database acceptance.
