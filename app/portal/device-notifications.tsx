"use client";

import { useEffect, useState } from "react";
import { notificationWorker } from "../pwa";
import { api } from "./ui";

type Delivery = "accepted" | "expired" | "failed";
const appleMobile = () => /iPhone|iPod|iPad/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const windowPushManager = () => (window as Window & { pushManager?: PushManager }).pushManager;

function supported() {
  return "Notification" in window &&
    (Boolean(windowPushManager()) || ("serviceWorker" in navigator && "PushManager" in window));
}

function applicationKey(publicKey: string) {
  const base64 = publicKey.replaceAll("-", "+").replaceAll("_", "/");
  const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  if (decoded.length !== 65) throw new Error("Phone push setup is unavailable.");
  return Uint8Array.from(decoded, (byte) => byte.charCodeAt(0));
}

function endpointBody(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  const body = new FormData();
  body.set("endpoint", endpoint ?? subscription.endpoint);
  if (keys) for (const field of ["p256dh", "auth"]) body.set(field, keys[field] ?? "");
  return body;
}

// Remove this device from the portal’s alert list and turn off its browser subscription.
export async function disableDeviceNotifications() {
  if (!supported()) return;
  const manager = windowPushManager() ?? (await navigator.serviceWorker.getRegistration())?.pushManager;
  const subscription = await manager?.getSubscription();
  if (!subscription) return;
  try {
    await api("disable-device-notifications", endpointBody(subscription), AbortSignal.timeout(4000));
  } finally {
    await subscription.unsubscribe();
  }
}

// Let a member enable, disable, or test phone alerts on their current device.
export function DeviceNotifications() {
  const [ready, setReady] = useState<{ manager: PushManager; key: Uint8Array<ArrayBuffer> }>();
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      // On iPhone and iPad, the portal needs to be opened from the Home Screen to enable alerts.
      if (appleMobile() && !installed()) {
        setMessage("On iPhone or iPad, add Overcomers to your Home Screen in Safari. Open it from the Home Screen to enable phone alerts.");
        return;
      }
      if (!supported()) {
        setMessage("This browser does not support phone push notifications.");
        return;
      }
      try {
        const native = windowPushManager();
        const [manager, { publicKey }] = await Promise.all([
          native ?? notificationWorker().then((worker) => worker.pushManager),
          api<{ publicKey: string }>("push-settings", undefined, controller.signal),
        ]);
        const subscription = await manager.getSubscription();
        // Check whether a subscription already on this device is registered to the signed-in account.
        const saved = subscription
          ? await api<{ enabled: boolean }>("device-notification-status", endpointBody(subscription), controller.signal)
          : null;
        if (controller.signal.aborted) return;
        setEnabled(saved?.enabled ?? false);
        setReady({ manager, key: applicationKey(publicKey) });
      } catch {
        if (!controller.signal.aborted) setMessage("Phone push setup is currently unavailable. Close and reopen the bell to retry.");
      }
    }
    void Promise.resolve().then(load);
    return () => controller.abort();
  }, []);

  async function update(action: "enable" | "disable" | "test") {
    if (!ready) return;
    setBusy(true);
    setMessage("");
    try {
      if (action === "disable") {
        await disableDeviceNotifications();
        setEnabled(false);
        return;
      }
      const subscription = action === "enable"
        ? await ready.manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: ready.key,
        })
        : await ready.manager.getSubscription();
      if (!subscription) {
        setEnabled(false);
        setMessage("This phone needs to be enabled again.");
        return;
      }
      const { delivery } = await api<{ delivery: Delivery }>(
        action === "enable" ? "enable-device-notifications" : "test-device-notification",
        endpointBody(subscription),
      );
      setEnabled(delivery !== "expired");
      if (delivery === "expired") await subscription.unsubscribe().catch(() => {});
      setMessage(delivery === "accepted"
        ? "Test sent. Check this phone’s notifications."
        : delivery === "expired"
          ? "This phone’s subscription expired. Enable phone notifications again."
          : "The push service could not accept the test. Try sending it again.");
    } catch (error) {
      if (action === "disable") setEnabled(Boolean(await ready.manager.getSubscription().catch(() => null)));
      const brave = (navigator as Navigator & { brave?: { isBrave(): Promise<boolean> } }).brave;
      if (Notification.permission === "denied") {
        setMessage("Notifications are blocked. Allow Overcomers notifications in your device or browser settings.");
      } else if (error instanceof Error && /push service error/i.test(error.message) && await brave?.isBrave().catch(() => false)) {
        setMessage("Brave requires Use Google services for push messaging in Settings → Privacy and security. Relaunch Brave after enabling it.");
      } else {
        setMessage(error instanceof Error ? error.message : "Could not update phone notifications.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notification-panel-status stack-sm">
      <strong className="card-title">Phone push notifications</strong>
      {ready && (
        <>
          <p className="card-desc">{enabled ? "Enabled on this device." : "Get alerts on this device even when the portal is closed."}</p>
          <div className="portal-tabs">
            <button className="btn btn-outline btn-sm" type="button" disabled={busy} onClick={() => update(enabled ? "disable" : "enable")}>
              {enabled ? "Turn off" : "Enable on this device"}
            </button>
            {enabled && <button className="btn btn-outline btn-sm" type="button" disabled={busy} onClick={() => update("test")}>Send test notification</button>}
          </div>
        </>
      )}
      <p className="card-desc" role="status">{busy ? "Contacting the push service…" : message}</p>
    </div>
  );
}
