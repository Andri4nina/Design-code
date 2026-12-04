import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div tw="flex h-full w-full items-center justify-center bg-[#07080a]">
        <div tw="flex h-20 w-20 bg-[#6ef0a5]" />
      </div>
    ),
    size,
  );
}
