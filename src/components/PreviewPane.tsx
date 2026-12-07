"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import Icon from "./Icon";
import { usePaymentConfirmation } from "./usePaymentConfirmation";
import styles from "./PreviewPane.module.css";

/**
 * Watermarked preview (DIO-13, DIO-39): fetches the PDF bytes from the
 * session-cookie-gated endpoint and hands them to our pdf.js viewer, so the
 * document renders identically in every browser under our own chrome — no
 * <iframe>, no browser PDF UI, no blob URL. A failure (no upload yet,
 * expired session) still shows the crafted pt-PT message.
 *
 * Once the payment is confirmed (DIO-89) it loads the paid PDF by itself,
 * from the payment-gated download endpoint, so nobody has to ask again for
 * what they just bought.
 *
 * pdf.js is client-only and heavy, so the viewer is code-split and never
 * server-rendered.
 */

const PdfViewer = dynamic(() => import("./pdf-viewer/PdfViewer"), {
  ssr: false,
  loading: () => <div className={styles.viewerSkeleton} aria-hidden="true" />,
});

type Status =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: ArrayBuffer };

async function fetchPdf(url: string, signal?: AbortSignal): Promise<Status> {
  const failed = "Não foi possível gerar a pré-visualização. Tenta novamente.";
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as
        | { errorMessagePt?: string }
        | null;
      return { kind: "error", message: body?.errorMessagePt ?? failed };
    }
    return { kind: "ready", data: await response.arrayBuffer() };
  } catch {
    return { kind: "error", message: failed };
  }
}

interface PreviewPaneProps {
  /** The server saw a payment or a success redirect; the record is still checked. */
  paid?: boolean;
  /** A preview finished rendering: its exact page count is now on the session (DIO-54). */
  onRendered?: () => void;
}

export default function PreviewPane({ paid = false, onRendered }: PreviewPaneProps = {}) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const confirmation = usePaymentConfirmation(paid);
  const unlocked = paid && confirmation.kind === "ready";
  const loading = status.kind === "loading" || (unlocked && status.kind === "idle");

  useEffect(() => {
    if (!unlocked) return;
    const controller = new AbortController();
    void fetchPdf("/api/session/download", controller.signal).then((result) => {
      if (!controller.signal.aborted) setStatus(result);
    });
    return () => controller.abort();
  }, [unlocked]);

  async function loadPreview() {
    setStatus({ kind: "loading" });
    const result = await fetchPdf(unlocked ? "/api/session/download" : "/api/session/preview");
    setStatus(result);
    // Only a preview render stores the page count the budget reads (DIO-54).
    if (result.kind === "ready" && !unlocked) onRendered?.();
  }

  return (
    <div className={styles.wrapper}>
      <button
        type="button"
        className={styles.button}
        onClick={() => void loadPreview()}
        disabled={loading}
      >
        <Icon name="eye" />
        {loading
          ? unlocked
            ? "A carregar o teu currículo…"
            : "A gerar pré-visualização…"
          : unlocked
            ? "Ver currículo"
            : "Ver pré-visualização"}
      </button>

      {loading && <div className={styles.viewerSkeleton} aria-hidden="true" />}

      {status.kind === "error" && (
        <p className={styles.statusError} role="alert">
          {status.message}
        </p>
      )}

      {status.kind === "ready" && <PdfViewer data={status.data} />}
    </div>
  );
}
