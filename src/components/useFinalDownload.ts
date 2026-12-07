"use client";

import { useState } from "react";

const DOWNLOAD_FAILED_PT = "Não foi possível descarregar o teu currículo. Tenta novamente.";

type DownloadState =
  | { kind: "idle" }
  | { kind: "downloading" }
  | { kind: "error"; message: string };

/** Fetches the paid PDF and hands it to the browser as a file (DIO-15). */
export function useFinalDownload() {
  const [downloadState, setDownloadState] = useState<DownloadState>({ kind: "idle" });

  /** Resolves true once the file has been handed over. */
  async function download(): Promise<boolean> {
    setDownloadState({ kind: "downloading" });

    try {
      const response = await fetch("/api/session/download");
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { errorMessagePt?: string }
          | null;
        setDownloadState({ kind: "error", message: body?.errorMessagePt ?? DOWNLOAD_FAILED_PT });
        return false;
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "curriculo-formatado.pdf";
      link.click();
      URL.revokeObjectURL(url);
      setDownloadState({ kind: "idle" });
      return true;
    } catch {
      setDownloadState({ kind: "error", message: DOWNLOAD_FAILED_PT });
      return false;
    }
  }

  return { downloadState, download };
}
