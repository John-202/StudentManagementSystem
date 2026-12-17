// Edge Function: create-user (Deno runtime, plain JavaScript).
// Browser -> this function (with the caller's JWT) -> service-role client.
// Authorisation is decided in SQL (provision_user); this function only verifies identity, invites, and compensates on failure.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '',   // set to your site origin; empty = deny cross-origin
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'Authentication required' });

  const url = Deno.env.get('SUPABASE_URL');
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  // 1. Identity comes from the verified JWT, never from the request body.
  const { data: caller, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !caller?.user) return json(401, { error: 'Invalid or expired session' });

  // 2. Minimal input validation (SQL re-validates and constrains everything else).
  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Invalid JSON' }); }
  const email = String(body?.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return json(422, { error: 'A valid email is required' });
  if (!body.first_name?.trim() || !body.last_name?.trim()) return json(422, { error: 'First and last name are required' });
  const { email: _drop, ...payload } = body;

  // 3. Pre-authorise BEFORE creating anything, so unauthorised callers cannot trigger invitation emails.
  const dept = payload.department_id || null;
  const checks = payload.role === 'student' ? [['students.manage', dept]]
               : payload.role === 'lecturer' ? [['lecturers.manage', dept]]
               : [['roles.assign', null], ['users.manage', null]];
  for (const [code, d] of checks) {
    const { data: ok, error: permissionErr } = await admin.rpc('has_permission_for', { p_user: caller.user.id, p_code: code, p_department: d });
    if (permissionErr) {
      console.error('permission check failed', permissionErr.message);
      return json(500, { error: 'Account service is not configured. Apply the database migrations and check the Edge Function logs.' });
    }
    if (!ok) return json(403, { error: 'You are not allowed to create this kind of account' });
  }

  // 4. Invite (user sets own password via emailed link) then provision atomically; compensate on failure.
  const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: Deno.env.get('INVITE_REDIRECT_URL') ?? undefined });
  if (inviteErr || !invited?.user) {
    console.error('invite failed', inviteErr?.message);
    return json(502, { error: 'Could not send the invitation. Check Auth email/SMTP settings and whether the account already exists.' });
  }
  const { data: result, error: provErr } = await admin.rpc('provision_user',
    { p_user: invited.user.id, p_actor: caller.user.id, p_payload: payload });
  if (provErr) {
    await admin.auth.admin.deleteUser(invited.user.id);               // compensation: no orphan auth user
    console.error('provision failed', provErr.message);
    const safe = provErr.code === 'P0001' ? provErr.message : 'Account could not be created';
    return json(provErr.code === '42501' ? 403 : 422, { error: safe });
  }
  return json(201, result);
});
