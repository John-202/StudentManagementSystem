# See CampusFlow running: ~15 minutes, free

You need: a free Supabase account, a browser, and either Python 3 or Node (only to serve the folder on your computer).
This sets up a **demo/staging** system with sample data. Do not use it for real student records until you have followed `documentation/DEPLOYMENT.md` and the production checklist.

## 1. Create the backend
1. supabase.com -> **New project** (any name/region, note the database password). Wait until it is ready.
2. **SQL Editor -> New query**: paste the entire contents of `database/all-in-one.sql` -> **Run**. (Run it once, on a new project.)
3. New query: paste `database/seed/dev_seed_sql_editor.sql` -> Run. (Sample departments, programmes, courses, semester, policy values, grading scale.)
4. **Authentication -> Users -> Add user -> Create new user**, tick **Auto Confirm User**, one per row (choose any passwords you will remember):
   `admin@campusflow.demo`, `deptadmin@campusflow.demo`, `hod@campusflow.demo`, `lecturer@campusflow.demo`, `student@campusflow.demo`
5. New query: paste `scripts/demo-data-sql-editor.sql` -> Run. You should see `Demo data loaded.` (It links the five users to their roles and loads 13 students, registrations, results, announcements and notifications.)

## 2. Connect the website
1. **Project Settings -> API**: copy the **Project URL** and the **anon / publishable key**. These are public client values. Never use the `service_role`/secret key or database password in the website.
2. From the project folder, create `.env` from `.env.example`, enter those two public values in `.env`, then generate the browser config:
   ```powershell
   Copy-Item .env.example .env
   notepad .env
   node scripts/generate-env.mjs
   ```
   Keep `.env` private; it is ignored by Git. Do not paste credentials into chat or commit them.
3. Serve the project folder over HTTP. On Windows use `py -m http.server 8080` (or `python -m http.server 8080`); otherwise use `python3 -m http.server 8080` or `npx serve -l 8080 .`.
4. Open **http://localhost:8080/login.html**. (Double-clicking the HTML file will not work: the app uses ES modules, which browsers only load over http.)
5. Optional (only for the "forgot password" email): **Authentication -> URL Configuration** -> add `http://localhost:8080/reset-password.html` to Redirect URLs.

## 3. Take the tour (sign in with the passwords you chose)
| Sign in as | What to look at |
|---|---|
| **admin@campusflow.demo** | Dashboard: account-status donut, students by department, recent system activity (from the audit log), calendar. Then **Users**, **Settings** (policy values + grading scale), **Audit Logs**, **Reports** (try Excel / PDF export). |
| **deptadmin@campusflow.demo** | Dashboard (registrations, programmes, levels, lecturer activity). **Registrations**: approve or reject the 2 pending. **Courses**, **Lecturers**, **Announcements** (write one, publish it). |
| **hod@campusflow.demo** | Dashboard shows results awaiting your review. **Result Approvals**: open CSC102 -> **Approve** -> **Publish**. **Reports**: performance and grade distribution. |
| **lecturer@campusflow.demo** | Dashboard (courses and submission progress). **Results**: CSC101 is published (locked), CSC102 is submitted (locked until the HOD acts). **Students**: download the roster CSV. |
| **student@campusflow.demo** | Dashboard (GPA, registered courses, results, deadlines). **Registration** (approved: read-only + print), **Results** (published only, GPA), **My Profile** (upload a picture, change password). After the HOD publishes CSC102, refresh the student's results. |

Things to try: sign in as the student and open `admin/users.html` (you are sent to "Access denied"); suspend a user as admin and watch their next page load fail; open the browser's developer console: there should be no CSP errors.

## 4. What needs one more step
- **Registering students / creating staff accounts from the screens** uses an Edge Function (it needs the Supabase CLI to deploy): see `documentation/DEPLOYMENT.md` section 4. Without it, those buttons report an error; everything else works.
- **Invitation and password-reset emails** need SMTP configured in Supabase (the built-in sender is for testing and rate-limited).
- **Putting it online** for others: publish the folder (without `database/ tests/ scripts/ supabase/ documentation/ deploy/`) to a static host, copy `deploy/_headers` to the site root, add your site address to Supabase Authentication -> URL Configuration.

## Troubleshooting
| Symptom | Cause / fix |
|---|---|
| Orange "Not connected" banner on the login page | `js/config/env.js` is still empty or the folder was opened as a file |
| "Your account is not set up yet" after signing in | The user exists in Authentication but step 1.5 was run before creating that user: create it, run the demo-data script again (safe to re-run) |
| Dashboards show an error with a Retry button | The SQL steps 2-3 were not all run, or the key/URL belong to another project |
| Blank page, errors in the console | Open via http://localhost, not file:// |
| Want to start over | Create a new Supabase project (fastest) and repeat from step 1 |

Remove the demo users and data before real use. Full documentation: `documentation/README.md`.
