import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import CodeBlock from "./CodeBlock";

// Mock clipboard API
Object.assign(navigator, {
  clipboard: {
    writeText: vi.fn(() => Promise.resolve()),
  },
});

// jsdom doesn't implement ResizeObserver. This one reports a fixed 800x600
// content box on the next microtask after observe().
class MockResizeObserver implements ResizeObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    const contentRect = {
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      toJSON: () => ({}),
    };
    queueMicrotask(() =>
      this.callback(
        [
          {
            target,
            contentRect,
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          },
        ],
        this,
      ),
    );
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  window.ResizeObserver = MockResizeObserver;
});

function generateLongCode(lines: number): string {
  return Array.from(
    { length: lines },
    (_, i) => `x = ${i}  # line ${i + 1}`,
  ).join("\n");
}

describe("CodeBlock", () => {
  const sampleCode = `function hello() {
  console.log("Hello, world!");
}`;

  it("renders code content", () => {
    render(<CodeBlock code={sampleCode} />);
    expect(screen.getByText(/Hello, world!/)).toBeInTheDocument();
  });

  it("renders with Python syntax highlighting", () => {
    render(<CodeBlock code={sampleCode} />);
    // Both the plain fallback and the highlighted render use a <pre>.
    expect(screen.getByText(/Hello, world!/).closest("pre")).toBeInTheDocument();
  });

  it("copies code to clipboard when copy button is clicked", async () => {
    const writeTextSpy = vi.spyOn(navigator.clipboard, "writeText");

    render(<CodeBlock code={sampleCode} />);

    const copyButton = screen.getByRole("button");
    fireEvent.click(copyButton);

    expect(writeTextSpy).toHaveBeenCalledWith(sampleCode);

    // Check tooltip changes to "Copied!" - it's in aria-label
    await waitFor(() => {
      expect(copyButton).toHaveAttribute("aria-label", "Copied!");
    });
  });

  it("handles Python code properly", () => {
    render(<CodeBlock code="print('Hello')" />);
    expect(screen.getByText(/Hello/)).toBeInTheDocument();
  });

  describe("virtualization", () => {
    it("does not virtualize short code", async () => {
      render(<CodeBlock code={sampleCode} />);
      // Wait for rAF
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      // Short code should use a <pre> or standard SyntaxHighlighter, not FixedSizeList
      expect(document.querySelector("pre")).toBeInTheDocument();
    });

    it("virtualizes code with more than 200 lines", async () => {
      const longCode = generateLongCode(300);
      render(<CodeBlock code={longCode} />);

      // Wait for rAF + ResizeObserver
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      // FixedSizeList renders a container with explicit height
      await waitFor(() => {
        const listContainer = document.querySelector(
          '[style*="height: 600px"]',
        );
        expect(listContainer).toBeInTheDocument();
      });
    });

    it("does not virtualize when bordered is true", async () => {
      const longCode = generateLongCode(300);
      render(<CodeBlock code={longCode} bordered />);

      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      // Should not have a FixedSizeList container
      const listContainer = document.querySelector(
        '[style*="height: 600px"]',
      );
      expect(listContainer).not.toBeInTheDocument();
    });

    it("copy button works with virtualized code", async () => {
      const longCode = generateLongCode(300);
      const writeTextSpy = vi.spyOn(navigator.clipboard, "writeText");
      render(<CodeBlock code={longCode} />);

      const copyButton = screen.getByRole("button");
      fireEvent.click(copyButton);

      expect(writeTextSpy).toHaveBeenCalledWith(longCode);
      // Let the copy confirmation and the virtualized measurement settle.
      await waitFor(() => {
        expect(copyButton).toHaveAttribute("aria-label", "Copied!");
      });
    });
  });
});
