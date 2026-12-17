Deploy: `supabase functions deploy create-user`  (JWT verification stays ON.)
Secrets: `supabase secrets set ALLOWED_ORIGIN=https://your-site INVITE_REDIRECT_URL=https://your-site/reset-password.html`
SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by the platform; never put the service key in the browser.
Requires custom SMTP configured in Supabase Auth for invitation emails.

For local testing, use the exact browser origin in `ALLOWED_ORIGIN` (for example `http://127.0.0.1:8080`, not `http://localhost:8080` unless that is the origin in the address bar). Set the matching `/reset-password.html` URL as `INVITE_REDIRECT_URL` and allow it in Supabase Auth URL Configuration. Example:

`supabase secrets set ALLOWED_ORIGIN=http://127.0.0.1:8080 INVITE_REDIRECT_URL=http://127.0.0.1:8080/reset-password.html`

Run `database/account_provisioning_check.sql` in the Supabase SQL Editor to check the database-side prerequisites. This does not deploy the Edge Function.
