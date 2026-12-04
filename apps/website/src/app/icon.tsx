import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

// Icône du site : le carré du logo sur fond sombre (styles via la prop `tw`).
export default function Icon() {
  return new ImageResponse(
    (
      <div tw="flex h-full w-full items-center justify-center rounded-xl bg-[#07080a]">
        <div tw="flex h-8 w-8 bg-[#6ef0a5]" />
      </div>
    ),
    size,
  );
}
