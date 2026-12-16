# Database
`migrations/001..018` are applied in numeric order and are forward-only after any production deployment. `seed/dev_seed.sql` is development-only (refuses to run without an explicit opt-in). Policies and functions are inside the migrations by design (one ordered source of truth). Verify with `bash tests/run-db-tests.sh <scratch db url> [--supabase]`.
