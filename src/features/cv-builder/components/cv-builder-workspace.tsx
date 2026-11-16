"use client";

import { useState } from "react";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import { CvEditorForm } from "@/features/cv-builder/components/cv-editor-form";
import { CvPreview } from "@/features/cv-builder/components/cv-preview";
import { CvTemplateSelector } from "@/features/cv-builder/components/cv-template-selector";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import type { CvDocument, CvTemplateId } from "@/features/cv-builder/types/cv-document";
import { validateCvDocument } from "@/features/cv-builder/lib/cv-validation";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

type WorkspacePanel = "editor" | "preview";

export function CvBuilderWorkspace() {
  const [document, setDocument] = useState<CvDocument>(createDemoCv);
  const [selectedTemplate, setSelectedTemplate] =
    useState<CvTemplateId>("modern-clean");
  const [activePanel, setActivePanel] = useState<WorkspacePanel>("editor");
  const [touchedFields, setTouchedFields] = useState<string[]>([]);
  const fieldErrors = validateCvDocument(document);

  function markFieldTouched(fieldName: string) {
    setTouchedFields((current) =>
      current.includes(fieldName) ? current : [...current, fieldName],
    );
  }

  return (
    <main
      className={styles.workspace}
      data-active-panel={activePanel}
      id="main-content"
    >
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <span className={styles.brandName}>{cvBuilderMessages.header.brand}</span>
        </div>
        <p className={styles.draftStatus} aria-live="polite">
          <span className={styles.statusDot} aria-hidden="true" />
          {cvBuilderMessages.header.draftStatus}
        </p>
      </header>

      <div className={styles.pageIntro}>
        <p className={styles.eyebrow}>{cvBuilderMessages.page.eyebrow}</p>
        <h1 className={styles.pageTitle}>{cvBuilderMessages.page.title}</h1>
        <p className={styles.pageDescription}>
          {cvBuilderMessages.page.description}
        </p>
      </div>

      <div className={styles.draftNotice} role="note">
        {cvBuilderMessages.page.draftNotice}
      </div>

      <div
        className={styles.mobileSwitcher}
        role="group"
        aria-label={cvBuilderMessages.mobileSwitcher.label}
      >
        <button
          type="button"
          className={styles.mobileSwitcherButton}
          aria-pressed={activePanel === "editor"}
          onClick={() => setActivePanel("editor")}
        >
          {cvBuilderMessages.mobileSwitcher.editor}
        </button>
        <button
          type="button"
          className={styles.mobileSwitcherButton}
          aria-pressed={activePanel === "preview"}
          onClick={() => setActivePanel("preview")}
        >
          {cvBuilderMessages.mobileSwitcher.preview}
        </button>
      </div>

      <div className={styles.workspaceGrid}>
        <section
          className={`${styles.panel} ${styles.editorPanel}`}
          aria-labelledby="editor-heading"
        >
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.panelStep}>{cvBuilderMessages.editor.step}</p>
              <h2 id="editor-heading" className={styles.panelTitle}>
                {cvBuilderMessages.editor.heading}
              </h2>
            </div>
            <span className={styles.panelHint}>{cvBuilderMessages.editor.draft}</span>
          </div>
          <CvEditorForm
            document={document}
            errors={fieldErrors}
            touchedFields={touchedFields}
            onChange={setDocument}
            onFieldBlur={markFieldTouched}
          />
        </section>

        <section
          className={`${styles.panel} ${styles.previewPanel}`}
          aria-labelledby="preview-heading"
        >
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.panelStep}>{cvBuilderMessages.preview.step}</p>
              <h2 id="preview-heading" className={styles.panelTitle}>
                {cvBuilderMessages.preview.heading}
              </h2>
            </div>
            <span className={styles.previewPageLabel}>{cvBuilderMessages.preview.pageLabel}</span>
          </div>

          <CvTemplateSelector
            selectedTemplate={selectedTemplate}
            onSelect={setSelectedTemplate}
          />
          <CvPreview document={document} selectedTemplate={selectedTemplate} />
        </section>
      </div>
    </main>
  );
}
