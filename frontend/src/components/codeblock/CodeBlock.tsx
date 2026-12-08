import React, { lazy, Suspense, useState, useEffect, useMemo } from "react";
import { Box, IconButton, Tooltip, useTheme } from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import oneLight from "react-syntax-highlighter/dist/esm/styles/prism/one-light";
import oneDark from "react-syntax-highlighter/dist/esm/styles/prism/one-dark";
import { FixedSizeList } from "react-window";
import { useContainerHeight } from "../../lib/hooks/useContainerHeight";
import { elementAt } from "../../lib/utils/array";
import type { createElementProps } from "react-syntax-highlighter";

// Prism loads on first code render; until then the block shows the plain <pre> below.
const SyntaxHighlighter = lazy(() => import("./syntax"));

// The library's node type is declared module-private; reach it through an exported type.
type SyntaxNode = createElementProps["node"];

function renderNode(
  node: SyntaxNode,
  stylesheet: Record<string, React.CSSProperties>,
  useInlineStyles: boolean,
  key: React.Key,
): React.ReactNode {
  if (node.type === "text") return node.value;
  if (node.tagName === undefined) return null;

  // Parse the library's `any[]` className once, at the boundary.
  const classNames: string[] = [];
  for (const c of (node.properties?.className ?? []) as unknown[]) {
    if (typeof c === "string") classNames.push(c);
  }
  let props: Record<string, unknown>;
  if (useInlineStyles) {
    const nonToken = classNames.filter((c) => c !== "token");
    const style: React.CSSProperties = {};
    // Object.assign skips missing (undefined) sources, so absent classes are no-ops.
    for (const cls of nonToken) {
      Object.assign(style, stylesheet[cls]);
    }
    // Handle compound selectors (e.g. "keyword.control")
    if (nonToken.length >= 2) {
      Object.assign(style, stylesheet[nonToken.join(".")]);
      Object.assign(style, stylesheet[nonToken.slice().reverse().join(".")]);
    }
    props = { key, style };
  } else {
    props = { key, className: classNames.join(" ") };
  }

  const children = node.children?.map((child: SyntaxNode, i: number) =>
    renderNode(child, stylesheet, useInlineStyles, `${key}-${i}`),
  );
  return React.createElement(node.tagName, props, children);
}

const VIRTUALIZATION_LINE_THRESHOLD = 200;
const LINE_HEIGHT_PX = 20;

type CodeBlockProps = {
  code: string;
  bordered?: boolean;
};

const styles = {
  container: {
    position: "relative",
  },
  copyButton: {
    position: "absolute",
    top: 4,
    right: 4,
    zIndex: 1,
  },
  pre: {
    fontFamily: "monospace",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
};

export default React.memo(function CodeBlock({ code, bordered = false }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [highlighted, setHighlighted] = useState(false);
  const theme = useTheme();
  const syntaxTheme = theme.palette.mode === "dark" ? oneDark : oneLight;
  const { containerRef, height: containerHeight } = useContainerHeight();

  useEffect(() => {
    setHighlighted(false);
    const id = requestAnimationFrame(() => setHighlighted(true));
    return () => cancelAnimationFrame(id);
  }, [code]);

  const lineCount = useMemo(() => {
    let count = 1;
    for (let i = 0; i < code.length; i++) {
      if (code[i] === "\n") count++;
    }
    return count;
  }, [code]);

  const canVirtualize =
    !bordered && lineCount > VIRTUALIZATION_LINE_THRESHOLD;
  const shouldVirtualize = canVirtualize && containerHeight > 0;

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      (err: unknown) => console.error("Copy failed:", err),
    );
  };

  const virtualizedRenderer = useMemo(() => {
    if (!shouldVirtualize) return undefined;

    return ({
      rows,
      stylesheet,
      useInlineStyles,
    }: {
      rows: SyntaxNode[];
      stylesheet: Record<string, React.CSSProperties>;
      useInlineStyles: boolean;
    }): React.ReactNode => (
      <FixedSizeList
        height={containerHeight}
        itemCount={rows.length}
        itemSize={LINE_HEIGHT_PX}
        width="100%"
        style={{ paddingTop: 12, boxSizing: "content-box" }}
      >
        {({
          index,
          style,
        }: {
          index: number;
          style: React.CSSProperties;
        }) => {
          // react-window only asks for indices in [0, itemCount), so a missing row is a library bug.
          const row = elementAt(rows, index);
          if (row === undefined) throw new Error(`virtualized row ${index} out of range`);
          return (
            <div
              style={{
                ...style,
                top: (typeof style.top === "number" ? style.top : 0) + 12,
                lineHeight: `${LINE_HEIGHT_PX}px`,
                whiteSpace: "pre",
                padding: "0 12px",
              }}
            >
              {renderNode(row, stylesheet, useInlineStyles, `line-${index}`)}
            </div>
          );
        }}
      </FixedSizeList>
    );
  }, [shouldVirtualize, containerHeight]);

  const plain = (
    <pre
      style={{
        margin: 0,
        padding: 12,
        fontSize: "0.85rem",
        fontFamily: "monospace",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      }}
    >
      {code}
    </pre>
  );

  return (
    <Box
      sx={{
        ...styles.container,
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        ...(canVirtualize && {
          overflow: "hidden",
        }),
      }}
    >
      {/* Copy Button */}
      <Box sx={styles.copyButton}>
        <Tooltip title={copied ? "Copied!" : "Copy"}>
          <IconButton size="small" onClick={handleCopy}>
            <ContentCopyIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {/* Scrollable Code with Syntax Highlighting */}
      <Box
        {...(canVirtualize && { ref: containerRef })}
        sx={{
          flex: 1,
          minHeight: 0,
          ...(canVirtualize
            ? { overflow: "hidden" }
            : { overflowY: "auto" }),
          ...(bordered && {
            border: `1px solid ${theme.palette.divider}`,
            borderRadius: 2,
            bgcolor: theme.palette.background.paper,
          }),
          "& pre": {
            margin: "0 !important",
            padding: "12px !important",
            fontSize: "0.85rem !important",
            fontFamily: "monospace !important",
            background: "transparent !important",
          },
          "& code, & div[class*='language-']": {
            background: "transparent !important",
          },
        }}
      >
        {highlighted && (!canVirtualize || shouldVirtualize) ? (
          <Suspense fallback={plain}>
            <SyntaxHighlighter
              language="python"
              style={syntaxTheme}
              customStyle={{
                margin: 0,
                padding: shouldVirtualize ? 0 : 12,
                fontSize: "0.85rem",
                fontFamily: "monospace",
                background: "transparent",
              }}
              wrapLines={shouldVirtualize}
              wrapLongLines={!shouldVirtualize}
              {...(virtualizedRenderer !== undefined && {
                renderer: virtualizedRenderer,
              })}
              PreTag={shouldVirtualize ? "div" : "pre"}
              CodeTag={shouldVirtualize ? "div" : "code"}
            >
              {code}
            </SyntaxHighlighter>
          </Suspense>
        ) : (
          plain
        )}
      </Box>
    </Box>
  );
});
