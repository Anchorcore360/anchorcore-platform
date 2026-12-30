import { gateway } from './gateway.mjs';
// Deploy-time substitution: SHA-256 of the random scoped Netlify credential.
// Never commit the credential itself. Keep native Supabase credentials on Supabase.
const modern=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
const key=modern.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const handle=gateway({expectedHash:'__RRTA_GATEWAY_HASH__',supabaseUrl:Deno.env.get('SUPABASE_URL'),serviceKey:key});
Deno.serve(handle);
