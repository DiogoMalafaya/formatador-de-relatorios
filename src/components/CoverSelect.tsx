"use client";

import { useRef, useState } from "react";
import { getCovers } from "@/lib/covers";
import styles from "./CoverSelect.module.css";

/**
 * Cover template gallery (DIO-12). Selecting a card saves it against the
 * session immediately — the actual re-render happens wherever the preview
 * lives (DIO-13), which only needs `session.coverId`, not a re-upload.
 */

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "error"; message: string }
  | { kind: "saved" };

interface CoverSelectProps {
  /** Restores a previously saved choice when the wizard step is revisited (DIO-37). */
  initialCoverId?: string;
  /** Notifies the setup wizard (DIO-37) that this step is now satisfied. */
  onSaved?: (coverId: string) => void;
  /**
   * True while a choice is being saved. The wizard holds Continuar until it
   * settles, so it never moves on with the previous cover (DIO-100).
   */
  onSavingChange?: (saving: boolean) => void;
}

export default function CoverSelect({ initialCoverId, onSaved, onSavingChange }: CoverSelectProps) {
  const covers = getCovers();
  const [selectedId, setSelectedId] = useState(initialCoverId ?? "");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // The last choice the server confirmed, restored if a save fails, and a
  // counter so a slow earlier response can't overwrite a later click.
  const savedIdRef = useRef(initialCoverId ?? "");
  const requestRef = useRef(0);

  async function handleSelect(coverId: string) {
    const request = ++requestRef.current;
    const isLatest = () => request === requestRef.current;
    setSelectedId(coverId);
    setStatus({ kind: "saving" });
    onSavingChange?.(true);

    function fail(message: string) {
      if (!isLatest()) return;
      setSelectedId(savedIdRef.current);
      setStatus({ kind: "error", message });
      onSavingChange?.(false);
    }

    try {
      const response = await fetch("/api/session/cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coverId }),
      });
      const body = (await response.json()) as
        | { ok: true; coverId: string }
        | { ok: false; errorMessagePt: string };

      if (!body.ok) {
        fail(body.errorMessagePt);
        return;
      }
      savedIdRef.current = coverId;
      if (!isLatest()) return;
      setStatus({ kind: "saved" });
      onSaved?.(coverId);
      onSavingChange?.(false);
    } catch {
      fail("Não foi possível guardar a capa. Tenta novamente.");
    }
  }

  return (
    <div className={styles.wrapper}>
      <p className={styles.label}>Capa</p>
      <div className={styles.gallery} role="radiogroup" aria-label="Modelo de capa">
        {covers.map((cover) => (
          <button
            key={cover.id}
            type="button"
            role="radio"
            aria-checked={selectedId === cover.id}
            className={`${styles.card} ${selectedId === cover.id ? styles.cardSelected : ""}`}
            onClick={() => void handleSelect(cover.id)}
          >
            <span
              className={styles.thumbnail}
              dangerouslySetInnerHTML={{ __html: cover.thumbnailSvg }}
            />
            <span className={styles.cardName}>{cover.name}</span>
          </button>
        ))}
      </div>

      {status.kind === "saving" && (
        <p className={styles.statusInfo} role="status">
          A guardar…
        </p>
      )}
      {status.kind === "error" && (
        <p className={styles.statusError} role="alert">
          {status.message}
        </p>
      )}
      {status.kind === "saved" && (
        <p className={styles.statusSuccess} role="status">
          Capa guardada.
        </p>
      )}
    </div>
  );
}
