import { result } from "@/lib/chms";
import { database } from "@/lib/supabase";
import { deliverPendingPushes } from "@/lib/web-push";

export const maxDuration = 60;

// The daily scheduler calls this route to queue reminders and send pending alerts. It must provide the server secret.
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }

  try {
    const db = database();
    result(await db.rpc("chms_queue_daily_notifications"));
    await deliverPendingPushes(db);
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    console.error("Daily notifications could not be processed", error);
    return Response.json({ error: "Daily notifications could not be processed." }, { status: 503, headers });
  }
}
