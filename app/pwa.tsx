"use client";

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";

type InstallPrompt = Event & {
  prompt: () => Promise<{ outcome: "accepted" | "dismissed" }>;
};
const InstallContext = createContext<{ prompt: InstallPrompt | null; installed: boolean; clear: () => void }>({
  prompt: null,
  installed: false,
  clear: () => {},
});

let worker: Promise<ServiceWorkerRegistration> | undefined;
// Register the browser helper that receives phone alerts and caches scanner files.
export function notificationWorker() {
  worker ??= navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).catch((error) => {
    worker = undefined;
    throw error;
  });
  return worker;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const display = window.matchMedia("(display-mode: standalone)");
    const syncDisplay = () => setInstalled(display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const capture = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const didInstall = () => {
      setPrompt(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", didInstall);
    display.addEventListener("change", syncDisplay);
    const frame = window.requestAnimationFrame(syncDisplay);
    if ("serviceWorker" in navigator) void notificationWorker().catch(() => {});
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", didInstall);
      display.removeEventListener("change", syncDisplay);
    };
  }, []);

  return (
    <InstallContext.Provider value={{ prompt, installed, clear: () => setPrompt(null) }}>
      {children}
    </InstallContext.Provider>
  );
}

// Offer installation when the browser supports it, or show the steps for adding the portal manually.
export function InstallAppButton() {
  const { prompt, installed, clear } = useContext(InstallContext);
  const dialog = useRef<HTMLDialogElement>(null);
  const [instructions, setInstructions] = useState(false);
  if (installed) return null;

  function open() {
    setInstructions(false);
    dialog.current?.showModal();
  }

  async function install() {
    if (!prompt) {
      setInstructions(true);
      return;
    }
    dialog.current?.close();
    try {
      await prompt.prompt();
    } catch {
      setInstructions(true);
      dialog.current?.showModal();
    } finally {
      clear();
    }
  }

  return (
    <>
      <button className="icon-btn" type="button" aria-label="Install Overcomers app" title="Install app" onClick={open}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4" />
        </svg>
      </button>
      <dialog ref={dialog} className="portal-install-dialog" aria-labelledby="install-app-heading">
        <div className="stack-sm">
          <h2 className="card-title" id="install-app-heading">Install Overcomers</h2>
          {instructions ? (
            <p className="card-desc">On iPhone or iPad, open Safari’s Share menu and choose Add to Home Screen. On other devices, look for Install app or Add to Home Screen in the browser menu.</p>
          ) : (
            <p className="card-desc">Add the Overcomers portal to your home screen for quick access.</p>
          )}
          <div className="portal-tabs">
            <form method="dialog"><button className="btn btn-outline">{instructions ? "Done" : "Cancel"}</button></form>
            {!instructions && <button className="btn btn-dark" type="button" onClick={install}>Install</button>}
          </div>
        </div>
      </dialog>
    </>
  );
}
