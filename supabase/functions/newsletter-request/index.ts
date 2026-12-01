const allowedOrigin = "https://taketezy.github.io";
const cors = { "Access-Control-Allow-Origin": allowedOrigin, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
function respond(status: number, body: object) {
 return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
Deno.serve(async (req: Request) => {
 if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
 if (req.method !== "POST") return respond(405, {error:"Method not allowed"});
 if (req.headers.get("origin") !== allowedOrigin) return respond(403, {error:"Origin not allowed"});
 try {
  if (!req.headers.get("content-type")?.includes("application/json")) return respond(415,{error:"JSON required"});
  const raw = await req.text();
  if (raw.length > 2048) return respond(413,{error:"Request too large"});
  const body = JSON.parse(raw);
  if (body.website) return respond(200,{ok:true});
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (body.consent !== true || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respond(400,{error:"Enter a valid email and agree to the notice."});
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const result = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/submit_newsletter_request", {
   method:"POST", headers:{"apikey":key,"Authorization":"Bearer "+key,"Content-Type":"application/json"},
   body:JSON.stringify({request_email:email})
  });
  if (!result.ok) return respond(503,{error:"Please try again later."});
  if (await result.json() !== true) return respond(429,{error:"Please try again in a few minutes."});
  return respond(200,{ok:true});
 } catch { return respond(400,{error:"Please check your request and try again."}); }
});