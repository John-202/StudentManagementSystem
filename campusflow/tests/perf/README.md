# RLS performance benchmark
Loads 20,000 students / 120,000 registered courses / 120,000 published results into a SCRATCH database and times the real role-scoped queries.
```
createdb cf_bench && for f in database/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -d cf_bench -f $f; done   # needs an `auth` schema (see tests/local_supabase_stub.sql)
psql -d cf_bench -f tests/perf/load.sql
psql -d cf_bench -f tests/perf/run.sql
```
Reference results (PostgreSQL 16, single vCPU sandbox, after migration 017): student own results 16 ms, lecturer roster 2 ms, dept-admin student page 2 ms, HOD result batches 23 ms, sysadmin GPA distribution 423 ms.
Before 017 the same unfiltered `results` read took 14 s (student) and 24 s (lecturer): re-run after any policy change.
