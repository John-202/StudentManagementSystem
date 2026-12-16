Vendored, self-hosted, pinned third-party code (each version was >14 days old when vendored, 2026-12-07 / 2026-12-02):
  @supabase/supabase-js 2.119.0 (UMD)          lucide 1.73.0 (UMD)
  jspdf 4.2.1 (UMD) + jspdf-autotable 5.0.9    exceljs 4.4.0 (browser bundle)
SRI hashes: SHA384.txt (HTML pages) and js/config/vendor.js (lazily loaded export libraries). Update both when re-vendoring.
Maintenance note: exceljs has not had a release since 2023; `npm audit` reports 7 moderate issues, all in its Node-only transitive
dependencies (glob, archiver, uuid) that are not part of the browser bundle's code path. Alternative if you want a maintained library: SheetJS (distributed from cdn.sheetjs.com).
