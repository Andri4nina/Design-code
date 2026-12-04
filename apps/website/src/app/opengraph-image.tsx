import { ImageResponse } from "next/og";
import { logoSvg } from "@/lib/logo-svg";
import { site } from "@/lib/site";

export const alt = `${site.name} — ${site.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Styles via la prop `tw` (Tailwind) supportée par ImageResponse.
const src = `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString("base64")}`;

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div tw="flex h-full w-full flex-col justify-between bg-[#07080a] p-20 text-[#e8ebf0]">
        <div tw="flex items-center text-3xl text-[#6ef0a5]">
          {/* eslint-disable-next-line @next/next/no-img-element -- image rendue par ImageResponse */}
          <img src={src} width={64} height={64} tw="mr-5" alt="" />
          {site.name.toUpperCase()}
        </div>
        <div tw="flex flex-col">
          <div tw="text-8xl font-bold tracking-tight">{site.tagline}</div>
          <div tw="mt-8 text-3xl text-[#a3aab7]">
            Design · Code · Preview · IA · Tests · CI/CD
          </div>
        </div>
      </div>
    ),
    size,
  );
}
