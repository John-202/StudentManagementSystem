# Database
`migrations/001..018` are applied in numeric order and are forward-only after any production deployment. `seed/dev_seed.sql` is development-only (refuses to run without an explicit opt-in). Policies and functions are inside the migrations by design (one ordered source of truth). Verify with `bash tests/run-db-tests.sh <scratch db url> [--supabase]`.

For account-creation setup troubleshooting, run `account_provisioning_check.sql` in Supabase SQL Editor. It is read-only and checks the database-side RPCs, role permissions, and student/staff ID formats; the `create-user` Edge Function must be deployed and configured separately.
