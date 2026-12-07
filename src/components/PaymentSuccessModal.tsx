"use client";

import { useEffect, useRef } from "react";
import Icon from "./Icon";
import { useFinalDownload } from "./useFinalDownload";
import { usePaymentConfirmation } from "./usePaymentConfirmation";
import styles from "./PaymentSuccessModal.module.css";

/**
 * What the student sees on the way back from Stripe (DIO-89): a modal over the
 * blurred page that thanks them and offers the download. It claims success
 * only once the session record says paid. Closing it lands on the wizard.
 */
export default function PaymentSuccessModal() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const status = usePaymentConfirmation();
  const { downloadState, download } = useFinalDownload();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Runs for every way out: the buttons, the download and the Escape key.
  function handleClose() {
    // Drop the query only once the record is paid, so that a reload before
    // then still waits for the payment instead of offering checkout again.
    if (status.kind === "ready") {
      window.history.replaceState(null, "", window.location.pathname);
    }
    document.getElementById("preparar")?.scrollIntoView();
  }

  async function handleDownload() {
    // Stays open until the file arrives, so a failure is never swallowed.
    if (await download()) dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="payment-success-title"
      onClose={handleClose}
    >
      <div className={styles.body}>
        {status.kind === "ready" ? (
          <>
            <span className={styles.badge}>
              <Icon name="check" size={24} />
            </span>
            <h2 id="payment-success-title" className={styles.title}>
              Pagamento confirmado. Obrigado!
            </h2>
            <p className={styles.text}>O teu currículo está pronto, sem marca de água.</p>
            <button
              type="button"
              className={styles.download}
              onClick={() => void handleDownload()}
              disabled={downloadState.kind === "downloading"}
            >
              <Icon name="download" />
              {downloadState.kind === "downloading" ? "A descarregar…" : "Descarregar currículo"}
            </button>
            {downloadState.kind === "error" && (
              <p className={styles.error} role="alert">
                {downloadState.message}
              </p>
            )}
          </>
        ) : (
          <>
            <h2 id="payment-success-title" className={styles.title}>
              Obrigado!
            </h2>
            {status.kind === "error" ? (
              <p className={styles.error} role="alert">
                {status.message}
              </p>
            ) : (
              <p className={styles.text} role="status">
                {status.kind === "delayed"
                  ? "A confirmação está a demorar mais do que o esperado. O pagamento não se perde — atualiza a página dentro de alguns minutos."
                  : "A confirmar o pagamento…"}
              </p>
            )}
          </>
        )}

        <button type="button" className={styles.close} onClick={() => dialogRef.current?.close()}>
          Fechar
        </button>
      </div>
    </dialog>
  );
}
