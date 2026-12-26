# Libraries kept on our own site

| File | What it does | Came from |
|---|---|---|
| `supabase-2.119.2.js` | Login and syncing (both apps) | npm `@supabase/supabase-js` 2.119.2, `dist/umd/supabase.js` |
| `xlsx-0.20.3.full.min.js` | Reads and writes Excel files (timesheet). Loaded only for an import or export | https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz, `dist/xlsx.full.min.js` |

To update one: download the new version, put the version in the file name, then change the name where it's used
(`index.html` and `jobs/index.html` for Supabase, `XLSX_FILE` in `js/import.js` for Excel).
SheetJS versions before 0.20.2 have known security faults, and npm only has the old ones, so use the address above.
