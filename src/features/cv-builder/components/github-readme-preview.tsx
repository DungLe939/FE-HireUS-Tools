import { Fragment, useMemo, useState, type ReactNode } from "react";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import {
  getSafeGitHubRepositoryPageUrl,
  limitGitHubReadmePreview,
  parseGitHubReadmeMarkdown,
  type GitHubReadmeBlock,
  type GitHubReadmeInlineNode,
} from "@/features/cv-builder/lib/github-readme-markdown";
import styles from "@/features/cv-builder/styles/cv-builder.module.css";

interface GitHubReadmePreviewProps {
  content: string | null;
  repositoryUrl: string;
  warning: string | null;
}

// Render node inline bằng React để mọi nội dung README đều được escape theo mặc định.
function renderReadmeInline(
  nodes: GitHubReadmeInlineNode[],
  keyPrefix: string,
): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.value}</Fragment>;
      case "code":
        return <code className={styles.githubImportInlineCode} key={key}>{node.value}</code>;
      case "strong":
        return <strong key={key}>{renderReadmeInline(node.children, key)}</strong>;
      case "emphasis":
        return <em key={key}>{renderReadmeInline(node.children, key)}</em>;
      case "strike":
        return <del key={key}>{renderReadmeInline(node.children, key)}</del>;
      case "link":
        return (
          <a href={node.href} key={key} rel="noopener noreferrer" target="_blank">
            {renderReadmeInline(node.children, key)}
          </a>
        );
    }
  });
}

// Render các block Markdown đã chuẩn hóa, không dùng HTML thô hay tải tài nguyên README.
function renderReadmeBlock(block: GitHubReadmeBlock, index: number): ReactNode {
  const key = `readme-block-${index}`;
  switch (block.type) {
    case "heading": {
      const Heading = block.level === 1 ? "h5" : "h6";
      return (
        <Heading className={styles.githubImportMarkdownHeading} key={key}>
          {renderReadmeInline(block.children, key)}
        </Heading>
      );
    }
    case "paragraph":
      return <p key={key}>{renderReadmeInline(block.children, key)}</p>;
    case "quote":
      return <blockquote key={key}>{renderReadmeInline(block.children, key)}</blockquote>;
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List key={key}>
          {block.items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>{renderReadmeInline(item, `${key}-${itemIndex}`)}</li>
          ))}
        </List>
      );
    }
    case "code":
      return (
        <pre className={styles.githubImportCodeBlock} key={key}>
          <code data-language={block.language ?? undefined}>{block.value}</code>
        </pre>
      );
  }
}

// README chỉ là nội dung xem trước độc lập; đổi chế độ đọc không chạm vào CvDocument.
export function GitHubReadmePreview({
  content,
  repositoryUrl,
  warning,
}: GitHubReadmePreviewProps) {
  const copy = cvBuilderMessages.editor.githubImport;
  const [showOriginal, setShowOriginal] = useState(false);
  const displayedReadme = useMemo(
    () => (content === null ? null : limitGitHubReadmePreview(content)),
    [content],
  );
  const blocks = useMemo(
    () => (displayedReadme ? parseGitHubReadmeMarkdown(displayedReadme.text) : []),
    [displayedReadme],
  );
  const safeRepositoryUrl = getSafeGitHubRepositoryPageUrl(repositoryUrl);

  if (displayedReadme === null) {
    return (
      <div className={styles.githubImportReadme}>
        <h5>{copy.sourceReadme}</h5>
        <p className={styles.githubImportReadmeWarning} role="status">
          {warning ?? copy.readmeUnavailable}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.githubImportReadme}>
      <div className={styles.githubImportReadmeToolbar}>
        <h5>{copy.sourceReadme}</h5>
        <div aria-label={copy.readmeViewModes} className={styles.githubImportReadmeModes} role="group">
          <button
            aria-pressed={!showOriginal}
            className={styles.githubImportReadmeMode}
            type="button"
            onClick={() => setShowOriginal(false)}
          >
            {copy.readmeReadable}
          </button>
          <button
            aria-pressed={showOriginal}
            className={styles.githubImportReadmeMode}
            type="button"
            onClick={() => setShowOriginal(true)}
          >
            {copy.readmeRaw}
          </button>
        </div>
      </div>
      {safeRepositoryUrl ? (
        <a
          className={styles.githubImportReadmeLink}
          href={safeRepositoryUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          {copy.readmeOnGitHub}
        </a>
      ) : null}
      <div className={styles.githubImportReadmeViewport}>
        {showOriginal ? (
          <pre className={styles.githubImportReadmeRaw}>{displayedReadme.text}</pre>
        ) : blocks.length > 0 ? (
          <div className={styles.githubImportMarkdown}>{blocks.map(renderReadmeBlock)}</div>
        ) : (
          <p className={styles.githubImportReadmeEmpty}>{copy.readmeNoReadableText}</p>
        )}
      </div>
      {displayedReadme.truncated ? (
        <p className={styles.githubImportReadmeWarning} role="status">{copy.readmeTruncated}</p>
      ) : null}
    </div>
  );
}
