"use client";

import { useEffect, useRef, useState } from "react";
import { takePendingFile } from "@/lib/upload/pendingFile";
import Icon from "./Icon";
import styles from "./UploadZone.module.css";

/**
 * Upload zone (DIO-8): drag & drop plus a file-picker fallback, both wired to
 * a hidden `<input type="file">` so mobile browsers get their native picker
 * for free — there is no separate mobile code path.
 *
 * Validates client-side first for instant PT feedback, then lets the server
 * (`/api/upload`) make the real call; a client-only check is a UX affordance,
 * not a security control, so every message shown here can also come back
 * from the server for a request that skipped the browser entirely.
 *
 * Works before hydration too (DIO-98): the zone is a native `<label>` for the
 * input, so a click opens the picker without any JavaScript, and a file
 * chosen before React attached `onChange` is picked up on mount instead of
 * being silently dropped.
 */

const MAX_UPLOAD_MB = 20;

type Status =
  | { kind: "idle" }
  | { kind: "uploading" }
  | { kind: "error"; message: string }
  | { kind: "success"; filename: string };

function precheck(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".docx")) {
    return "Apenas ficheiros .docx são aceites.";
  }
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return `O ficheiro excede o limite de ${MAX_UPLOAD_MB} MB.`;
  }
  return null;
}

interface UploadZoneProps {
  /** Set when the session already holds an upload, so a revisited step 1 shows it (DIO-37). */
  initialFilename?: string;
  /** Notifies the setup wizard (DIO-37) that this step is now satisfied. */
  onUploaded?: (filename: string) => void;
}

export default function UploadZone({ initialFilename, onUploaded }: UploadZoneProps) {
  const [status, setStatus] = useState<Status>(
    initialFilename ? { kind: "success", filename: initialFilename } : { kind: "idle" },
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    const precheckError = precheck(file);
    if (precheckError) {
      setStatus({ kind: "error", message: precheckError });
      return;
    }

    setStatus({ kind: "uploading" });

    const formData = new FormData();
    formData.set("file", file);

    try {
      const response = await fetch("/api/upload", { method: "POST", body: formData });
      const body = (await response.json()) as
        | { ok: true; sessionId: string }
        | { ok: false; errorMessagePt: string };

      if (!body.ok) {
        setStatus({ kind: "error", message: body.errorMessagePt });
        return;
      }

      setStatus({ kind: "success", filename: file.name });
      onUploaded?.(file.name);
    } catch {
      setStatus({
        kind: "error",
        message: "Não foi possível enviar o ficheiro. Tenta novamente.",
      });
    }
  }

  // A file chosen between the server render and hydration fired its `change`
  // event before React listened for it (DIO-98). Upload it now.
  useEffect(() => {
    const input = inputRef.current;
    const pending = takePendingFile(input);
    if (!input || !pending) return;
    input.value = "";
    void handleFile(pending);
    // Mount only: this is a one-off catch-up for the pre-hydration window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragOver(false);
    const file = event.dataTransfer.files[0];
    if (file) void handleFile(file);
  }

  function onInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void handleFile(file);
    // Reset so selecting the same file again still fires a change event.
    event.target.value = "";
  }

  const isUploading = status.kind === "uploading";

  return (
    <div className={styles.wrapper}>
      <label
        className={`${styles.zone} ${isDragOver ? styles.zoneDragOver : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={onDrop}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Carregar currículo em formato .docx"
        aria-busy={isUploading}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".docx"
          onChange={onInputChange}
          className={styles.hiddenInput}
          aria-hidden="true"
          tabIndex={-1}
        />
        <span className={styles.zoneIcon}>
          <Icon name="upload" size={20} />
        </span>
        <span className={styles.zoneTitle}>
          Arrasta o teu currículo .docx para aqui, ou clica para escolher um ficheiro
        </span>
        <span className={styles.zoneHint}>Apenas .docx · até {MAX_UPLOAD_MB} MB</span>
      </label>

      {status.kind === "uploading" && <p className={styles.statusInfo}>A enviar…</p>}
      {status.kind === "error" && (
        <p className={styles.statusError} role="alert">
          {status.message}
        </p>
      )}
      {status.kind === "success" && (
        <p className={styles.statusSuccess} role="status">
          «{status.filename}» enviado com sucesso.
        </p>
      )}
    </div>
  );
}
