"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { emptySlip, slipCategories, slipCents, type GivingSlip, type SlipField } from "./giving-slip";
import { Field, peso } from "./ui";
import { disposeTrOCR } from "./giving-trocr";

export function GivingSlipScan({ onApply }: { onApply: (draft: GivingSlip) => void }) {
  const [photo, setPhoto] = useState("");
  const [draft, setDraft] = useState<GivingSlip>(emptySlip);
  const [progress, setProgress] = useState("");
  const [engine, setEngine] = useState("");
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const [review, setReview] = useState<SlipField[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const activeScan = useRef<AbortController>(null);
  const cameraRequest = useRef<AbortController>(null);
  const cameraStream = useRef<MediaStream>(null);
  const video = useRef<HTMLVideoElement>(null);
  const phoneCapture = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    activeScan.current?.abort();
    disposeTrOCR();
    cameraRequest.current?.abort();
    cameraStream.current?.getTracks().forEach((track) => track.stop());
  }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);

  function closeCamera() {
    cameraRequest.current?.abort();
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = null;
    setStream(null);
    setCameraOpen(false);
    setCameraReady(false);
  }

  async function openCamera() {
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(window.isSecureContext
        ? "Live preview is unavailable in this browser."
        : "Live preview requires HTTPS or localhost.");
      return;
    }

    closeCamera();
    const request = new AbortController();
    cameraRequest.current = request;
    setCameraOpen(true);
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (request.signal.aborted) {
        nextStream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStream.current = nextStream;
      setStream(nextStream);
    } catch {
      if (request.signal.aborted) return;
      closeCamera();
      setCameraError("Could not open the camera. Check your browser’s camera permission or use a photo.");
    }
  }

  function capturePhoto() {
    const frame = video.current;
    const request = cameraRequest.current;
    if (!frame?.videoWidth || !frame.videoHeight || !request) return;
    const ratio = 1076 / 1648;
    const width = Math.min(frame.videoWidth, frame.videoHeight * ratio);
    const height = width / ratio;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width);
    canvas.height = Math.round(height);
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Could not capture the photo. Try again or upload a photo.");
      return;
    }
    context.drawImage(frame, (frame.videoWidth - width) / 2, (frame.videoHeight - height) / 2,
      width, height, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (request.signal.aborted) return;
      if (blob) void scan(new File([blob], "giving-slip.jpg", { type: "image/jpeg" }));
      else setCameraError("Could not capture the photo. Try again or upload a photo.");
    }, "image/jpeg", 0.95);
  }

  async function scan(file: File) {
    closeCamera();
    activeScan.current?.abort();
    const controller = new AbortController();
    activeScan.current = controller;
    setDraft(emptySlip);
    setApplied(false);
    setReview([]);
    setConfirmed(false);
    setError("");
    setEngine("");
    setPhoto(URL.createObjectURL(file));
    setProgress("Starting text recognition…");
    const timer = window.setTimeout(() => {
      controller.abort();
      setProgress("");
      setError("The scan took too long. Try a smaller photo or enter the values from the preview.");
    }, 180_000);
    try {
      const { scanGivingSlip } = await import("./giving-slip-ocr");
      const result = await scanGivingSlip(file, controller.signal, (message) => {
        if (!controller.signal.aborted) setProgress(message);
      });
      if (!controller.signal.aborted) {
        setDraft(result.draft);
        setReview(result.review);
        setEngine(result.engine);
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "The scan could not be read. Enter the values from the preview.");
      }
    } finally {
      window.clearTimeout(timer);
      if (activeScan.current === controller && !controller.signal.aborted) setProgress("");
    }
  }

  function updateDraft(field: SlipField, partial: Partial<GivingSlip>) {
    setDraft((previous) => ({ ...previous, ...partial }));
    setReview((previous) => previous.filter((item) => item !== field));
    setConfirmed(false);
    setApplied(false);
  }

  const values = slipCategories.map(({ key }) => draft.amounts[key]);
  const invalidAmount = values.some((value) => value.trim() && slipCents(value) === null);
  const allocationTotal = values.reduce((sum, value) => sum + (slipCents(value) ?? 0), 0);
  const paperTotal = slipCents(draft.total);
  const totalMismatch = paperTotal !== null && paperTotal !== allocationTotal;
  const needsConfirmation = review.length > 0 || paperTotal === null || totalMismatch;
  const needsReview = (field: SlipField) => review.includes(field);

  return (
    <details className="giving-slip-scan" onToggle={(event) => {
      if (!event.currentTarget.open) closeCamera();
    }}>
      <summary>Scan paper record</summary>
      <div className="stack">
        <p className="muted">Take or choose a straight photo showing the whole giving slip. The first scan downloads the handwriting model. Photos stay on this device. Check the scanned values against the slip before applying them.</p>
        <div className="giving-slip-file">
          <button type="button" className="btn btn-dark" onClick={() => void openCamera()} disabled={cameraOpen || Boolean(progress)}>Use camera</button>
          <Field
            label="Or upload a photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void scan(file);
              event.target.value = "";
            }}
          />
          <input
            ref={phoneCapture}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void scan(file);
              event.target.value = "";
            }}
          />
          {progress && (
            <button type="button" className="btn btn-outline" onClick={() => {
              activeScan.current?.abort();
              setProgress("");
            }}>Cancel scan</button>
          )}
        </div>
        {cameraOpen && (
          <div className="giving-slip-camera stack-sm">
            <p>Fit the whole slip inside the guide. Hold the camera straight above it.</p>
            <div className="giving-slip-camera-frame">
              <video ref={video} autoPlay muted playsInline onPlaying={() => setCameraReady(true)} aria-label="Giving slip camera preview" />
            </div>
            {!cameraReady && <p className="muted" role="status">Waiting for camera…</p>}
            <div className="flex gap8">
              <button type="button" className="btn btn-dark" disabled={!cameraReady} onClick={capturePhoto}>Capture and scan</button>
              <button type="button" className="btn btn-outline" onClick={closeCamera}>Close camera</button>
            </div>
          </div>
        )}
        {cameraError && (
          <div className="stack-sm">
            <p className="form-error" role="alert">{cameraError}</p>
            <div><button type="button" className="btn btn-outline" onClick={() => phoneCapture.current?.click()}>Open device camera</button></div>
          </div>
        )}
        {progress && <p className="muted" role="status">{progress}</p>}
        {engine && <p className="muted" role="status">Scanned with {engine}.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {photo && (
          <div className="giving-slip-review">
            <Image className="giving-slip-preview" src={photo} alt="Giving slip for comparison" width={1076} height={1648} unoptimized />
            {!progress && (
              <form className="stack" onSubmit={(event) => {
                event.preventDefault();
                if (!draft.date || !draft.method || invalidAmount || allocationTotal <= 0 || (needsConfirmation && !confirmed)) return;
                onApply(draft);
                setApplied(true);
              }}>
                <div className="form-grid">
                  <Field label={needsReview("name") ? "Giver name · check slip" : "Giver name"} data-review={needsReview("name")} value={draft.name} onChange={(event) => updateDraft("name", { name: event.target.value })} maxLength={120} />
                  <Field label={needsReview("date") ? "Giving date · check slip" : "Giving date"} data-review={needsReview("date")} type="date" value={draft.date} onChange={(event) => updateDraft("date", { date: event.target.value })} required />
                  {slipCategories.map(({ key, label }) => (
                    <Field
                      label={label + " (₱)" + (needsReview(key) ? " · check slip" : "")}
                      data-review={needsReview(key)}
                      key={key}
                      inputMode="decimal"
                      value={draft.amounts[key]}
                      onChange={(event) => updateDraft(key, { amounts: { ...draft.amounts, [key]: event.target.value } })}
                    />
                  ))}
                  <Field label={needsReview("total") ? "Written total (₱) · check slip" : "Written total (₱)"} data-review={needsReview("total")} inputMode="decimal" value={draft.total} onChange={(event) => updateDraft("total", { total: event.target.value })} />
                  <Field label="Payment method">
                    <select required value={draft.method} onChange={(event) => updateDraft("method", { method: event.target.value as GivingSlip["method"] })}>
                      <option value="">Select cash or GCash</option>
                      <option value="cash">Cash</option>
                      <option value="gcash">GCash</option>
                    </select>
                  </Field>
                </div>
                <p className={totalMismatch ? "form-error form-message" : "form-message"} role="status">
                  Allocation total <strong>{peso(allocationTotal)}</strong>
                  {paperTotal !== null && (totalMismatch ? " differs from the written total of " + peso(paperTotal) + "." : " matches the written total.")}
                  {!draft.total.trim() && ". Enter the total from the paper to compare."}
                </p>
                {invalidAmount && <p className="form-error">Enter each amount as pesos with up to two decimal places.</p>}
                {draft.total.trim() && paperTotal === null && <p className="form-error">Check the format of the written total.</p>}
                {needsConfirmation && (
                  <label className="checkline">
                    <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required />
                    I checked the amounts and any flagged fields against the paper slip.
                  </label>
                )}
                <div>
                  <button className="btn btn-outline" type="submit" disabled={invalidAmount || allocationTotal <= 0 || (needsConfirmation && !confirmed)}>
                    Fill contribution form
                  </button>
                </div>
                {applied && <p className="muted" role="status">Draft copied to the contribution form below.</p>}
              </form>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
