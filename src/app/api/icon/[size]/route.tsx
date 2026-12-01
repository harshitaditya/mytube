import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ size: string }> }
) {
  const { size: rawSize } = await context.params;
  const dim = rawSize === "192" ? 192 : rawSize === "180" ? 180 : 512;
  const badgeW = Math.round(dim * 0.72);
  const badgeH = Math.round(dim * 0.5);
  const badgeRadius = Math.round(dim * 0.14);
  const triSize = Math.round(dim * 0.22);

  return new ImageResponse(
    (
      <div
        style={{
          width: dim,
          height: dim,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#0f0f0f"
        }}
      >
        <div
          style={{
            width: badgeW,
            height: badgeH,
            borderRadius: badgeRadius,
            backgroundColor: "#ff0033",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          <svg
            width={triSize}
            height={triSize}
            viewBox="0 0 24 24"
            style={{ marginLeft: Math.round(dim * 0.02) }}
          >
            <polygon points="6,3 21,12 6,21" fill="#ffffff" />
          </svg>
        </div>
      </div>
    ),
    { width: dim, height: dim }
  );
}
