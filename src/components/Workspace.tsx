"use client";

import { formatLocalDeFormacao } from "@/lib/covers/details";
import type { CoverDetails } from "@/lib/covers/details";
import { useCallback, useState } from "react";
import { getSpecialtyById } from "@/lib/specialties";
import CheckoutButton from "./CheckoutButton";
import CoverSelect from "./CoverSelect";
import DownloadPanel from "./DownloadPanel";
import FormattingSummary from "./FormattingSummary";
import FormattingWarnings from "./FormattingWarnings";
import PageBudget from "./PageBudget";
import PreviewPane from "./PreviewPane";
import ThemeSelect from "./ThemeSelect";
import styles from "./Workspace.module.css";

/**
 * Two-pane document workspace (DIO-38), the wizard's final step.
 *
 * Right pane is dominated by the preview (≥60% of the viewport on desktop —
 * the container breaks out of the page column to make that true). Left rail
 * rehomes the formatting summary (DIO-17), warnings (DIO-18), document and
 * specialty facts with jump-back affordances into the wizard, the theme
 * picker (DIO-56) and the cover gallery (DIO-12), so neither change ever
 * leaves the workspace.
 *
 * The one primary action — checkout before payment (DIO-14), download after
 * (DIO-15) — is anchored so it stays visible without scrolling: as the sticky
 * rail's footer on desktop, as a fixed bottom bar on mobile.
 *
 * Everything here is client state over the same server session record the
 * wizard uses: changing an option re-renders in place, so the page never
 * navigates and scroll position is preserved. The preview is remounted (via
 * `key`) when the cover changes, which discards the now-stale render and
 * offers a fresh one — PreviewPane's internals are deliberately untouched
 * (its viewer is being replaced separately, build order 3/6).
 */

interface WorkspaceProps {
  uploadFilename?: string;
  specialtyId: string;
  coverId: string;
  /** House theme (DIO-56); empty means the default theme. */
  themeId: string;
  /** Local de formação and signatories (DIO-50); edited in the wizard's cover step. */
  coverDetails?: CoverDetails;
  /** Payment state as the server rendered it; DownloadPanel re-verifies by polling. */
  paid: boolean;
  /** Formatted server-side from the pricing lib; see CheckoutButton. */
  priceLabelPt: string;
  /** Mirrors the wizard's cover state so leaving and revisiting keeps the choice. */
  onCoverSaved: (coverId: string) => void;
  onThemeSaved: (themeId: string) => void;
  onEditUpload: () => void;
  onEditSpecialty: () => void;
  onEditCoverDetails: () => void;
}

export default function Workspace({
  uploadFilename,
  specialtyId,
  coverId,
  themeId,
  coverDetails,
  paid,
  priceLabelPt,
  onCoverSaved,
  onThemeSaved,
  onEditUpload,
  onEditSpecialty,
  onEditCoverDetails,
}: WorkspaceProps) {
  // Mobile-only accordion state; on desktop the CSS shows the rail regardless.
  const [railOpen, setRailOpen] = useState(false);
  // Page budget (DIO-54): refetched after every preview render; a divider
  // toggle discards the now-stale preview the way a cover change does.
  const [renderCount, setRenderCount] = useState(0);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [blockedMessagePt, setBlockedMessagePt] = useState<string | null>(null);
  const onRendered = useCallback(() => setRenderCount((count) => count + 1), []);
  // Dividers and chapter tabs both change the page's layout: re-render the preview.
  const onDividersChanged = useCallback(() => setLayoutVersion((version) => version + 1), []);

  const specialtyName = getSpecialtyById(specialtyId)?.name ?? specialtyId;

  return (
    <div className={styles.workspace}>
      <div className={styles.grid}>
        <div className={styles.previewCol}>
          <div className={styles.previewCard}>
            <div className={styles.previewHeader}>
              <h3 className={styles.previewTitle}>
                {paid ? "O teu currículo" : "Pré-visualização"}
              </h3>
              <p className={styles.previewHint}>
                {paid
                  ? "A versão final, sem marca de água, depois de confirmado o pagamento."
                  : "Gratuita, com marca de água. Se mudares o tema ou a capa, gera uma nova pré-visualização."}
              </p>
            </div>
            <div className={styles.previewSlot}>
              <PreviewPane
                key={`${coverId}|${themeId}|${JSON.stringify(coverDetails ?? {})}|${layoutVersion}`}
                paid={paid}
                onRendered={onRendered}
              />
            </div>
          </div>
        </div>

        <aside className={styles.rail} aria-label="Resumo e opções">
          <div className={styles.railScroll}>
            <FormattingWarnings />

            <button
              type="button"
              className={styles.railToggle}
              aria-expanded={railOpen}
              onClick={() => setRailOpen((open) => !open)}
            >
              Resumo e opções
              <span className={styles.railToggleChevron} aria-hidden="true">
                ▾
              </span>
            </button>

            <div className={styles.railBody} data-open={railOpen || undefined}>
              <section className={styles.railSection}>
                <div className={styles.railSectionHead}>
                  <h3 className={styles.railLabel}>Documento</h3>
                  <button type="button" className={styles.editButton} onClick={onEditUpload}>
                    Alterar
                  </button>
                </div>
                <p className={styles.railValue}>{uploadFilename ?? "Currículo carregado"}</p>
              </section>

              <section className={styles.railSection}>
                <div className={styles.railSectionHead}>
                  <h3 className={styles.railLabel}>Especialidade</h3>
                  <button type="button" className={styles.editButton} onClick={onEditSpecialty}>
                    Alterar
                  </button>
                </div>
                <p className={styles.railValue}>{specialtyName}</p>
              </section>

              <section className={styles.railSection}>
                <div className={styles.railSectionHead}>
                  <h3 className={styles.railLabel}>Local de formação</h3>
                  <button type="button" className={styles.editButton} onClick={onEditCoverDetails}>
                    Alterar
                  </button>
                </div>
                <p className={styles.railValue}>
                  {coverDetails ? formatLocalDeFormacao(coverDetails) : "Por indicar"}
                </p>
              </section>

              <section className={styles.railSection}>
                <PageBudget
                  refreshKey={renderCount}
                  onDividersChanged={onDividersChanged}
                  onTabsChanged={onDividersChanged}
                  onBlockedChange={setBlockedMessagePt}
                />
              </section>

              <section className={styles.railSection}>
                <ThemeSelect
                  specialtyId={specialtyId}
                  initialThemeId={themeId || undefined}
                  onSaved={onThemeSaved}
                />
              </section>

              <section className={styles.railSection}>
                <CoverSelect initialCoverId={coverId || undefined} onSaved={onCoverSaved} />
              </section>

              <section className={styles.railSection}>
                <div className={styles.railSectionHead}>
                  <h3 className={styles.railLabel}>Formatação</h3>
                </div>
                <FormattingSummary key={themeId} />
              </section>
            </div>
          </div>

          <div className={styles.actionBar}>
            {paid ? (
              <DownloadPanel />
            ) : (
              <>
                <CheckoutButton priceLabelPt={priceLabelPt} blockedMessagePt={blockedMessagePt} />
                <p className={styles.actionNote}>
                  Pagas uma única vez — sem conta, sem subscrição.
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
