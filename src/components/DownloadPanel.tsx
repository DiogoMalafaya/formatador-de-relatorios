"use client";

import Icon from "./Icon";
import { useFinalDownload } from "./useFinalDownload";
import { usePaymentConfirmation } from "./usePaymentConfirmation";
import styles from "./DownloadPanel.module.css";

/**
 * The workspace's post-payment action (DIO-15): waits for the payment to be
 * confirmed on the session record, then offers the clean PDF.
 */

export default function DownloadPanel() {
  const status = usePaymentConfirmation();
  const { downloadState, download } = useFinalDownload();

  if (status.kind === "ready") {
    return (
      <div className={styles.wrapper}>
        <p className={styles.statusReady}>O teu currículo está pronto.</p>
        <button
          type="button"
          className={styles.button}
          onClick={() => void download()}
          disabled={downloadState.kind === "downloading"}
        >
          <Icon name="download" />
          {downloadState.kind === "downloading" ? "A descarregar…" : "Descarregar currículo"}
        </button>
        {downloadState.kind === "error" && (
          <p className={styles.statusError} role="alert">
            {downloadState.message}
          </p>
        )}
      </div>
    );
  }

  if (status.kind === "delayed") {
    return (
      <p className={styles.statusInfo}>
        A confirmação está a demorar mais do que o esperado. O pagamento não se
        perde — atualiza a página dentro de alguns minutos para tentares o
        download novamente.
      </p>
    );
  }

  if (status.kind === "error") {
    return (
      <p className={styles.statusError} role="alert">
        {status.message}
      </p>
    );
  }

  return <p className={styles.statusInfo}>A confirmar o pagamento…</p>;
}
