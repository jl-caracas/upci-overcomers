"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { emptySlip, slipCategories, slipCents, type GivingSlip, type SlipField } from "./giving-slip";
import { Field, peso } from "./ui";
import { disposeTrOCR } from "./giving-trocr";
import { type Point, SlipAlignmentError, slipSize, validSlipCorners, type SlipCorners } from "./giving-slip-alignment";

const cornerNames = ["top left", "top right", "bottom right", "bottom left"];

// Read a photographed giving slip and let Finance review the suggested details before using them.
export function GivingSlipScan({ onApply }: { onApply: (draft: GivingSlip) => void }) {
  const [photo, setPhoto] = useState("");
  const [draft, setDraft] = useState<GivingSlip>(emptySlip);
  const [progress, setProgress] = useState("");
  const [engine, setEngine] = useState("");
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const [review, setReview] = useState<SlipField[]>([]);
  const [extraField, setExtraField] = useState<"building" | "others">("others");
  const [aligning, setAligning] = useState(false);
  const [corners, setCorners] = useState<Point[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraRatio, setCameraRatio] = useState(4 / 3);
  const [cameraError, setCameraError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const activeScan = useRef<AbortController>(null);
  const cameraRequest = useRef<AbortController>(null);
  const cameraStream = useRef<MediaStream>(null);
  const video = useRef<HTMLVideoElement>(null);
  const phoneCapture = useRef<HTMLInputElement>(null);
  const photoFile = useRef<File>(null);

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

  // Stop the camera when the preview closes so the device releases it.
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
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } },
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
    const canvas = document.createElement("canvas");
    canvas.width = frame.videoWidth;
    canvas.height = frame.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Could not capture the photo. Try again or upload a photo.");
      return;
    }
    context.drawImage(frame, 0, 0);
    canvas.toBlob((blob) => {
      if (request.signal.aborted) return;
      if (blob) void scan(new File([blob], "giving-slip.jpg", { type: "image/jpeg" }));
      else setCameraError("Could not capture the photo. Try again or upload a photo.");
    }, "image/jpeg", 0.95);
  }

  async function scan(file: File, alignment?: SlipCorners) {
    closeCamera();
    activeScan.current?.abort();
    const controller = new AbortController();
    activeScan.current = controller;
    setDraft(emptySlip);
    setApplied(false);
    setReview([]);
    setExtraField("others");
    setAligning(false);
    setConfirmed(false);
    setError("");
    setEngine("");
    if (photoFile.current !== file) {
      photoFile.current = file;
      setCorners([]);
      setPhoto(URL.createObjectURL(file));
    }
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
      }, alignment);
      if (!controller.signal.aborted) {
        setDraft(result.draft);
        setReview(result.review);
        setExtraField(result.extraField);
        setEngine(result.engine);
        if (!Object.values(result.draft.amounts).some((value) => (slipCents(value) ?? 0) > 0)) {
          setError("No amounts could be verified. Adjust the corners, retake the photo, or fill in the fields from the preview.");
        }
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        if (reason instanceof SlipAlignmentError) {
          if (!alignment) {
            setCorners([]);
            setAligning(true);
          }
          setError(alignment
            ? `${reason.message} Try a closer photo or enter the values from the preview.`
            : `${reason.message} Mark the paper corners on this photo to retry.`);
        } else {
          setError(reason instanceof Error ? reason.message : "The scan could not be read. Enter the values from the preview.");
        }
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
        <p className="muted">Take or choose a photo with all four paper corners visible. The scanner straightens the slip on this device. The first scan downloads the handwriting model.</p>
        <div className="giving-slip-file">
          <button type="button" className="btn btn-dark" onClick={() => void openCamera()} disabled={cameraOpen || Boolean(progress)}>Use camera</button>
          <Field
            label="Or upload a photo"
            type="file"
            accept="image/*"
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
            <p>Line up the slip with the guide and move it closer until the handwriting is sharp. Keep all four corners visible.</p>
            <div className="giving-slip-camera-frame" style={{ aspectRatio: cameraRatio, width: `min(100%, 30rem, ${56 * cameraRatio}dvh)` }}>
              <video ref={video} autoPlay muted playsInline onPlaying={(event) => {
                const { videoWidth, videoHeight } = event.currentTarget;
                if (videoWidth && videoHeight) setCameraRatio(videoWidth / videoHeight);
                setCameraReady(true);
              }} aria-label="Giving slip camera preview" />
              <span
                aria-hidden="true"
                className="giving-slip-camera-guide"
                style={{ width: `${Math.min(86, 86 * slipSize.width / slipSize.height / cameraRatio)}%`, aspectRatio: slipSize.width / slipSize.height }}
              />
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
        {photo && !progress && !aligning && (
          <div><button type="button" className="btn btn-outline" onClick={() => { setCorners([]); setAligning(true); }}>Adjust paper corners</button></div>
        )}
        {photo && aligning && (
          <section className="stack-sm" aria-label="Adjust paper corners">
            <p role="status">{corners.length < 4 ? `Mark the ${cornerNames[corners.length]} corner of the paper.` : validSlipCorners(corners) ? "Four corners marked." : "Corners overlap or are out of order. Reset and mark them again."}</p>
            <button type="button" className="giving-slip-corners" aria-label="Mark paper corners on the photo, starting at the top left" onClick={(event) => {
              if (!event.detail || corners.length >= 4) return;
              const rect = event.currentTarget.getBoundingClientRect();
              setCorners([...corners, { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }]);
            }}>
              <Image src={photo} alt="" width={1076} height={1648} unoptimized />
              {corners.map((point, index) => <span key={index} aria-hidden="true" style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}>{index + 1}</span>)}
            </button>
            <div className="portal-tabs">
              <button type="button" className="btn btn-dark" disabled={!validSlipCorners(corners)} onClick={() => {
                if (photoFile.current && validSlipCorners(corners)) void scan(photoFile.current, corners);
              }}>Scan aligned slip</button>
              <button type="button" className="btn btn-outline" onClick={() => setCorners([])}>Reset corners</button>
              <button type="button" className="btn btn-outline" onClick={() => { setAligning(false); setError(""); }}>Enter values manually</button>
            </div>
          </section>
        )}
        {photo && !aligning && (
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
                  {slipCategories.filter(({ key }) => (key !== "building" && key !== "others") || key === extraField).map(({ key, label }) => (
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
                  <Field label={needsReview("method") ? "Payment method · check slip" : "Payment method"}>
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
