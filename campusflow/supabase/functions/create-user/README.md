Deploy: `supabase functions deploy create-user`  (JWT verification stays ON.)
Secrets: `supabase secrets set ALLOWED_ORIGIN=https://your-site INVITE_REDIRECT_URL=https://your-site/reset-password.html`
SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by the platform; never put the service key in the browser.
Requires custom SMTP configured in Supabase Auth for invitation emails.
