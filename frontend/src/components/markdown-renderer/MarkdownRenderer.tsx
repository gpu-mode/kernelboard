import React, { lazy, Suspense, use } from "react";
import ReactMarkdown, { type Options as MarkdownOptions } from "react-markdown";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";
import { useTheme } from "@mui/material/styles";
import oneDark from "react-syntax-highlighter/dist/esm/styles/prism/one-dark";
import oneLight from "react-syntax-highlighter/dist/esm/styles/prism/one-light";

const SyntaxHighlighter = lazy(() => import("../codeblock/syntax"));

// The heavy plugins only transform syntax the content can be checked for up front, so they
// load on demand instead of riding along with every markdown render:
// - remark-math parses `$`/`$$` delimiters; rehype-katex also renders ```math fences.
// - rehype-raw only acts on raw HTML nodes, which need a `<` in the source.
// A false positive (e.g. "$10k prize") just loads the plugin; output is unchanged either way.
function needsMath(content: string): boolean {
  return content.includes("$") || /(?:```|~~~)[ \t]*math/.test(content);
}

function needsRaw(content: string): boolean {
  return content.includes("<");
}

type PluggableList = NonNullable<MarkdownOptions["rehypePlugins"]>;

// One promise per module so `use()` sees a stable identity across renders.
let mathModule: Promise<typeof import("./math")> | null = null;
let rawModule: Promise<typeof import("./raw")> | null = null;

function loadMath() {
  mathModule ??= import("./math");
  return mathModule;
}

function loadRaw() {
  rawModule ??= import("./raw");
  return rawModule;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    let out = "";
    // lib.d.ts types Array.isArray as `arg is any[]`; re-widen to the element type we know.
    for (const child of node as React.ReactNode[]) out += extractText(child);
    return out;
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

function HeadingWithAnchor({
  level,
  id,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & {
  level: 1 | 2 | 3 | 4 | 5 | 6;
}) {
  const Tag = `h${level}` as const;

  const handleClick = () => {
    // rehype-slug gives every heading an id; '' would only come from a raw-HTML heading.
    if (id !== undefined && id !== "") {
      window.history.replaceState(null, "", `#${id}`);
    }
  };

  return (
    <Tag
      id={id}
      onClick={handleClick}
      style={{ cursor: "pointer" }}
      {...props}
    >
      {children}
    </Tag>
  );
}

type MarkdownRendererProps = {
  content: string;
  imageProps?: MarkdownRendererImageProps;
};

type MarkdownRendererImageProps = {
  maxWidth?: string;
  minWidth?: string;
  width?: string;
  height?: string;
  align?: "left" | "right" | "center"; // restrict to valid values for textAlign
};

const defaultImageProps: MarkdownRendererImageProps = {
  width: "100%",
  maxWidth: "none",
  minWidth: "none",
  height: "auto",
  align: "center",
};

/**
 * MarkdownRenderer renders Markdown content with support for images and captions.
 *
 * It uses `react-markdown` along with `rehypeRaw` to allow parsing of raw HTML
 * such as <figure> and <figcaption> tags directly inside Markdown strings.
 *
 * This enables image + caption blocks to be rendered semantically and styled consistently.
 *
 * WARNING:
 * Do **not** use this component to render **untrusted** or **user-submitted** Markdown content.
 * `rehypeRaw` allows raw HTML to be parsed and injected into the DOM,
 * which could lead to Cross-Site Scripting (XSS) vulnerabilities
 * if malicious HTML like <img onerror="..."> or <script> is included.
 */
const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  imageProps,
}) => {
  const mergedImageProps = { ...defaultImageProps, ...imageProps };
  const { align, ...styleProps } = mergedImageProps;
  const theme = useTheme();
  const syntaxTheme = theme.palette.mode === "dark" ? oneDark : oneLight;

  // Start both loads before suspending on either. Suspends to the caller's boundary,
  // the same one that used to wait for these plugins as part of this chunk.
  const mathPending = needsMath(content) ? loadMath() : null;
  const rawPending = needsRaw(content) ? loadRaw() : null;
  const math = mathPending === null ? null : use(mathPending);
  const raw = rawPending === null ? null : use(rawPending);

  // Same plugin order as the always-on pipeline: raw -> slug -> katex.
  const remarkPlugins: PluggableList = [remarkGfm];
  const rehypePlugins: PluggableList = [];
  if (math !== null) remarkPlugins.push(math.remarkMath);
  if (raw !== null) rehypePlugins.push(raw.rehypeRaw);
  rehypePlugins.push(rehypeSlug);
  if (math !== null) rehypePlugins.push(math.rehypeKatex);

  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={{
        h1: ({ node: _node, children, ...props }) => (
          <HeadingWithAnchor level={1} {...props}>
            {children}
          </HeadingWithAnchor>
        ),
        h2: ({ node: _node, children, ...props }) => (
          <HeadingWithAnchor level={2} {...props}>
            {children}
          </HeadingWithAnchor>
        ),
        h3: ({ node: _node, children, ...props }) => (
          <HeadingWithAnchor level={3} {...props}>
            {children}
          </HeadingWithAnchor>
        ),
        h4: ({ node: _node, children, ...props }) => (
          <HeadingWithAnchor level={4} {...props}>
            {children}
          </HeadingWithAnchor>
        ),
        h5: ({ node: _node, children, ...props }) => (
          <HeadingWithAnchor level={5} {...props}>
            {children}
          </HeadingWithAnchor>
        ),
        h6: ({ node: _node, children, ...props }) => (
          <HeadingWithAnchor level={6} {...props}>
            {children}
          </HeadingWithAnchor>
        ),
        a: ({ node: _node, ...props }) => (
          <a
            style={{
              color: theme.palette.primary.main,
              textDecoration: "none",
            }}
            {...props}
          />
        ),
        figure: ({ node: _node, ...props }) => (
          <figure style={{ textAlign: align, margin: "1.5rem 0" }} {...props} />
        ),
        figcaption: ({ node: _node, ...props }) => (
          <figcaption
            style={{
              fontStyle: "italic",
              fontSize: "0.9rem",
              marginTop: "0.5rem",
            }}
            {...props}
          />
        ),
        img: ({ node: _node, ...props }) => {
          return (
            <div style={{ textAlign: align, margin: "0" }}>
              <img style={styleProps} {...props} alt={props.alt} />
            </div>
          );
        },
        code: ({ node: _node, className, children, style: _style, ref: _ref, ...props }) => {
          const langMatch = /language-(\w+)/.exec(className ?? "");
          // String(children) printed "[object Object]" when children contained elements.
          const code = extractText(children).replace(/\n$/, "");
          const isBlock = langMatch !== null || code.includes("\n");

          if (isBlock) {
            const customStyle: React.CSSProperties = {
              margin: "1rem 0",
              borderRadius: "8px",
              fontSize: "0.85rem",
            };
            // Until Prism loads, show the same box the highlighter will draw, uncolored.
            const plain = (
              <pre style={{ ...syntaxTheme['pre[class*="language-"]'], ...customStyle }}>
                <code style={{ ...syntaxTheme['code[class*="language-"]'], whiteSpace: "pre-wrap" }}>
                  {code}
                </code>
              </pre>
            );
            return (
              <Suspense fallback={plain}>
                <SyntaxHighlighter
                  language={langMatch?.[1] ?? "text"}
                  style={syntaxTheme}
                  customStyle={customStyle}
                  wrapLongLines
                  {...props}
                >
                  {code}
                </SyntaxHighlighter>
              </Suspense>
            );
          }

          return (
            <code
              className={className}
              style={{
                backgroundColor:
                  theme.palette.mode === "dark"
                    ? "rgba(255, 255, 255, 0.08)"
                    : "rgba(0, 0, 0, 0.06)",
                borderRadius: "4px",
                padding: "0.15rem 0.35rem",
                fontSize: "0.9em",
              }}
              {...props}
            >
              {children}
            </code>
          );
        },
      }}
    >
      {content}
    </ReactMarkdown>
  );
};

export default MarkdownRenderer;
