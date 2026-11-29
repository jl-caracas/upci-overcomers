"use client";

import { useEffect, useState } from "react";
import { notificationWorker } from "../pwa";
import { api } from "./ui";

function supported() {
  return "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
}

function endpointBody(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  const body = new FormData();
  body.set("endpoint", endpoint ?? subscription.endpoint);
  if (keys) for (const field of ["p256dh", "auth"]) body.set(field, keys[field] ?? "");
  return body;
}

export async function disableDeviceNotifications() {
  if (!supported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    await api("disable-device-notifications", endpointBody(subscription), AbortSignal.timeout(4000));
  } finally {
    await subscription.unsubscribe();
  }
}

export function DeviceNotifications() {
  const [ready, setReady] = useState<{ worker: ServiceWorkerRegistration; publicKey: string }>();
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (!supported()) {
        setMessage("For device alerts, use a supported browser or install the app on your iPhone or iPad.");
        return;
      }
      try {
        const [worker, { publicKey }] = await Promise.all([
          notificationWorker(),
          api<{ publicKey: string }>("push-settings", undefined, controller.signal),
        ]);
        const subscription = await worker.pushManager.getSubscription();
        if (controller.signal.aborted) return;
        setEnabled(Boolean(subscription));
        setReady({ worker, publicKey });
      } catch {
        if (!controller.signal.aborted) setMessage("Device notifications are currently unavailable.");
      }
    }
    void Promise.resolve().then(load);
    return () => controller.abort();
  }, []);

  async function toggle() {
    if (!ready) return;
    setBusy(true);
    setMessage("");
    try {
      if (enabled) {
        await disableDeviceNotifications();
        setEnabled(false);
      } else {
        const subscription = await ready.worker.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: ready.publicKey,
        });
        try {
          await api("enable-device-notifications", endpointBody(subscription));
        } catch (error) {
          await subscription.unsubscribe();
          throw error;
        }
        setEnabled(true);
      }
    } catch (error) {
      setEnabled(Boolean(await ready.worker.pushManager.getSubscription().catch(() => null)));
      setMessage(Notification.permission === "denied"
        ? "Notifications are blocked. Allow them in your browser’s site settings."
        : error instanceof Error ? error.message : "Could not update device notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notification-panel-status stack-sm">
      <strong className="card-title">Device notifications</strong>
      {ready && (
        <div>
          <button className="btn btn-outline btn-sm" type="button" disabled={busy} onClick={toggle}>
            {busy ? "Please wait…" : enabled ? "Turn off on this device" : "Enable on this device"}
          </button>
        </div>
      )}
      {message && <p className="card-desc" role="status">{message}</p>}
    </div>
  );
}
