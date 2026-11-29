import { generateVAPIDKeys, sendNotification } from "web-push";
import { RequestError, result, type Identity } from "./chms";

type Db = Identity["db"];
type Device = { endpoint: string; p256dh: string; auth: string };
type Delivery = "accepted" | "expired" | "failed";

function pushEndpoint(input: unknown) {
  if (typeof input !== "string" || input.length > 2048) throw new RequestError("Invalid push endpoint.");
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new RequestError("Invalid push endpoint.");
  }
  const hostname = url.hostname;
  const trusted = hostname === "fcm.googleapis.com" ||
    hostname.endsWith(".push.services.mozilla.com") ||
    hostname.endsWith(".push.apple.com") ||
    hostname.endsWith(".notify.windows.com");
  if (!trusted || url.protocol !== "https:" || url.port || url.username || url.password || url.hash)
    throw new RequestError("Device notifications are unavailable with this browser.");
  return url.href;
}

async function pushKeys(db: Db, initialize = false) {
  const select = () => db.from("web_push_keys").select("public_key,private_key").eq("singleton", true).maybeSingle();
  const response = await select();
  if (!initialize && response.error?.code === "PGRST205") return null;
  const existing = result(response);
  if (existing || !initialize) return existing;
  const keys = generateVAPIDKeys();
  result(await db.from("web_push_keys").upsert({
    singleton: true, public_key: keys.publicKey, private_key: keys.privateKey,
  }, { onConflict: "singleton", ignoreDuplicates: true }));
  return result(await select());
}

export async function deviceNotificationKey(db: Db) {
  return (await pushKeys(db, true))?.public_key;
}

export async function addPushDevice(user: Identity, data: FormData): Promise<Device> {
  const endpoint = pushEndpoint(data.get("endpoint"));
  const p256dh = String(data.get("p256dh") ?? "").replace(/=$/, "");
  const auth = String(data.get("auth") ?? "").replace(/==$/, "");
  if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth))
    throw new RequestError("Invalid device notification keys.");
  const device = { endpoint, p256dh, auth };
  result(await user.db.from("web_push_devices").upsert({
    ...device, account_id: user.id, subscribed_at: new Date().toISOString(),
  }));
  return device;
}

export async function findPushDevice(user: Identity, input: FormData): Promise<Device | null> {
  const endpoint = pushEndpoint(input.get("endpoint"));
  return result(await user.db.from("web_push_devices").select("endpoint,p256dh,auth")
    .eq("endpoint", endpoint).eq("account_id", user.id).maybeSingle());
}

export async function removePushDevice(user: Identity, input: FormData) {
  const endpoint = pushEndpoint(input.get("endpoint"));
  result(await user.db.from("web_push_devices").delete().eq("endpoint", endpoint).eq("account_id", user.id));
}

async function send(db: Db, keys: NonNullable<Awaited<ReturnType<typeof pushKeys>>>, device: Device, test: boolean): Promise<Delivery> {
  try {
    const payload = JSON.stringify({
      web_push: 8030,
      notification: {
        title: "Overcomers Church",
        body: test ? "Phone push notifications are working." : "You have a new update in the member portal.",
        navigate: "https://upci-overcomers.vercel.app/portal?inbox=1",
        tag: test ? "overcomers-push-test" : "overcomers-portal-update",
      },
    });
    await sendNotification({
      endpoint: pushEndpoint(device.endpoint),
      keys: { p256dh: device.p256dh, auth: device.auth },
    }, payload, {
      TTL: test ? 300 : 86_400,
      timeout: 5000,
      vapidDetails: {
        subject: "https://upci-overcomers.vercel.app/",
        publicKey: keys.public_key,
        privateKey: keys.private_key,
      },
    });
    return "accepted";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await db.from("web_push_devices").delete().eq("endpoint", device.endpoint).eq("auth", device.auth);
      return "expired";
    }
    console.warn("Device notification delivery failed", status ?? "unknown");
    return "failed";
  }
}

export async function sendDeviceTest(db: Db, device: Device): Promise<Delivery> {
  const keys = await pushKeys(db);
  return keys ? send(db, keys, device, true) : "failed";
}

export async function deliverPendingPushes(db: Db) {
  const keys = await pushKeys(db);
  if (!keys) return;
  const devices: Device[] = result(await db.rpc("chms_claim_web_push")) ?? [];
  for (let offset = 0; offset < devices.length; offset += 15) {
    await Promise.all(devices.slice(offset, offset + 15).map((device) => send(db, keys, device, false)));
  }
}
