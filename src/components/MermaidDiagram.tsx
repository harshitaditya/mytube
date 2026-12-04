"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Check, Code2, Copy, Download, Eye, GitBranch } from "lucide-react";
import type { AiDiagramData, AiDiagramNode } from "@/types/youtube";

interface MermaidDiagramProps {
  diagram: AiDiagramData;
  onJump?: (seconds: number) => void;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildGraphMermaidFallback(diagram: AiDiagramData): string | null {
  const nodes = diagram.nodes ?? [];
  if (nodes.length === 0) return null;
  const dir = diagram.direction === "LR" ? "LR" : "TD";
  const lines: string[] = [`flowchart ${dir}`];

  for (const n of nodes) {
    const label = `${n.label}${n.time ? ` (${n.time})` : ""}`.replace(/"/g, "'");
    if (n.shape === "decision") {
      lines.push(`  ${n.id}{"${label}"}`);
    } else if (n.shape === "start" || n.shape === "end") {
      lines.push(`  ${n.id}(["${label}"])`);
    } else {
      lines.push(`  ${n.id}["${label}"]`);
    }
  }

  const edges = diagram.edges ?? [];
  if (edges.length > 0) {
    for (const e of edges) {
      if (e.label) {
        lines.push(`  ${e.from} -->|"${e.label.replace(/"/g, "'")}"| ${e.to}`);
      } else {
        lines.push(`  ${e.from} --> ${e.to}`);
      }
    }
  } else {
    for (let i = 0; i < nodes.length - 1; i++) {
      lines.push(`  ${nodes[i].id} --> ${nodes[i + 1].id}`);
    }
  }
  return lines.join("\n");
}

function buildNativeSvgFallback(diagram: AiDiagramData): string {
  const nodes: AiDiagramNode[] =
    diagram.nodes && diagram.nodes.length > 0
      ? diagram.nodes
      : [{ id: "N1", label: diagram.title || "Flow Diagram", shape: "process" }];

  const width = 520;
  const boxW = 380;
  const boxH = 54;
  const gap = 36;
  const padY = 20;
  const height = padY * 2 + nodes.length * boxH + Math.max(0, nodes.length - 1) * gap;
  const cx = width / 2;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" style="max-width:${width}px;font-family:system-ui,-apple-system,sans-serif;">`,
    `<defs><marker id="mytube-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#ff4d6d"/></marker></defs>`
  ];

  nodes.forEach((node, idx) => {
    const x = (width - boxW) / 2;
    const y = padY + idx * (boxH + gap);
    const rx = node.shape === "start" || node.shape === "end" ? 26 : 10;
    const stroke =
      node.shape === "decision"
        ? "#f59e0b"
        : node.shape === "start"
          ? "#ff0033"
          : "#404040";
    const fill = node.shape === "decision" ? "#1e1a12" : "#181818";

    parts.push(
      `<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1.6" />`
    );

    const textY = node.time ? y + 23 : y + 32;
    parts.push(
      `<text x="${cx}" y="${textY}" text-anchor="middle" fill="#f1f1f1" font-size="13" font-weight="600">${escapeXml(
        node.label.slice(0, 52)
      )}</text>`
    );

    if (node.time) {
      parts.push(
        `<text x="${cx}" y="${y + 42}" text-anchor="middle" fill="#ff6b81" font-size="11" font-family="monospace">▶ ${escapeXml(
          node.time
        )}</text>`
      );
    }

    if (idx < nodes.length - 1) {
      const y1 = y + boxH;
      const y2 = y1 + gap - 4;
      const edge = (diagram.edges ?? []).find(
        (e) => e.from === node.id && e.to === nodes[idx + 1].id
      );
      parts.push(
        `<line x1="${cx}" y1="${y1}" x2="${cx}" y2="${y2}" stroke="#9ca3af" stroke-width="1.6" marker-end="url(#mytube-arrow)" />`
      );
      if (edge?.label) {
        parts.push(
          `<rect x="${cx - 60}" y="${y1 + 6}" width="120" height="18" rx="9" fill="#0f0f0f" stroke="#303030" />`,
          `<text x="${cx}" y="${y1 + 19}" text-anchor="middle" fill="#cbd5e1" font-size="10">${escapeXml(
            edge.label.slice(0, 22)
          )}</text>`
        );
      }
    }
  });

  parts.push("</svg>");
  return parts.join("");
}

export function MermaidDiagram({ diagram, onJump }: MermaidDiagramProps) {
  const reactId = useId();
  const safeDomId = useMemo(
    () => `mytube_mmd_${reactId.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    [reactId]
  );

  const [svgHtml, setSvgHtml] = useState<string>("");
  const [rendering, setRendering] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<"visual" | "code">("visual");
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;

    async function renderDiagram() {
      setRendering(true);
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          flowchart: {
            htmlLabels: false,
            useMaxWidth: true,
            curve: "basis"
          },
          sequence: {
            useMaxWidth: true
          },
          themeVariables: {
            background: "#0f0f0f",
            primaryColor: "#1b1b1b",
            primaryTextColor: "#f1f1f1",
            primaryBorderColor: "#ff0033",
            lineColor: "#9ca3af",
            secondaryColor: "#242424",
            secondaryBorderColor: "#3f3f46",
            tertiaryColor: "#161616",
            textColor: "#f1f1f1",
            nodeBkg: "#1b1b1b",
            nodeBorder: "#404040",
            clusterBkg: "#141414",
            clusterBorder: "#303030",
            edgeLabelBackground: "#141414",
            fontSize: "13px"
          }
        });

        const candidates: string[] = [diagram.mermaid];
        const fallbackGraph = buildGraphMermaidFallback(diagram);
        if (fallbackGraph && fallbackGraph !== diagram.mermaid) {
          candidates.push(fallbackGraph);
        }

        for (let i = 0; i < candidates.length; i++) {
          const code = candidates[i]?.trim();
          if (!code) continue;
          try {
            const parsed = await mermaid.parse(code, { suppressErrors: true });
            if (!parsed) continue;
            const { svg } = await mermaid.render(`${safeDomId}_${i}`, code);
            if (!cancelled && svg) {
              setSvgHtml(svg);
              setRendering(false);
              return;
            }
          } catch {
            // Try next candidate or native SVG fallback
          }
        }
      } catch {
        // Fall through to deterministic SVG
      }

      if (!cancelled) {
        setSvgHtml(buildNativeSvgFallback(diagram));
        setRendering(false);
      }
    }

    renderDiagram();

    return () => {
      cancelled = true;
    };
  }, [diagram, safeDomId]);

  const timestampedNodes = useMemo(
    () => (diagram.nodes ?? []).filter((n) => n.time && n.seconds !== undefined),
    [diagram.nodes]
  );

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(diagram.mermaid);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadSvg = () => {
    const svgContent = svgHtml || buildNativeSvgFallback(diagram);
    const safeSlug = diagram.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeSlug || "mytube-diagram"}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl border border-border bg-canvas p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent/20 text-accent">
            <GitBranch className="h-3.5 w-3.5" />
          </span>
          <h4 className="truncate text-xs font-bold uppercase tracking-wide text-white">
            {diagram.title}
          </h4>
          <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium uppercase text-muted">
            {diagram.diagramType}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === "visual" ? "code" : "visual"))}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 font-medium text-ink hover:border-ink/40"
          >
            {viewMode === "visual" ? (
              <>
                <Code2 className="h-3 w-3" />
                <span>Code</span>
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" />
                <span>Visual</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 font-medium text-ink hover:border-ink/40"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Mermaid</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 font-medium text-ink hover:border-ink/40"
          >
            <Download className="h-3 w-3" />
            <span>.svg</span>
          </button>
        </div>
      </div>

      {viewMode === "code" ? (
        <pre className="overflow-x-auto rounded-lg border border-border bg-[#0b1220] p-3 font-mono text-[11px] leading-relaxed text-sky-200">
          {diagram.mermaid}
        </pre>
      ) : rendering ? (
        <div className="flex h-36 items-center justify-center rounded-lg border border-border bg-[#0b0b0b] text-xs text-muted">
          Rendering flow diagram...
        </div>
      ) : (
        <div
          className="overflow-x-auto rounded-lg border border-border bg-[#0b0b0b] p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      )}

      {timestampedNodes.length > 0 && onJump && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted mr-1">
            Step Timestamps:
          </span>
          {timestampedNodes.map((node) => (
            <button
              key={node.id}
              type="button"
              onClick={() => onJump(node.seconds!)}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] transition hover:border-accent"
            >
              <span className="font-mono font-semibold text-accent">▶ {node.time}</span>
              <span className="text-ink">{node.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
