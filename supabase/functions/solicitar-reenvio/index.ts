import { createClient } from "jsr:@supabase/supabase-js@2";
import { makeResendHandler } from "../_shared/resend-handler.js";
import { sendEmail } from "../_shared/email.js";
Deno.serve(makeResendHandler({
  connect: () => {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Error("missing_configuration");
    return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  },
  sendEmail,
  env: (name: string) => Deno.env.get(name),
}));
