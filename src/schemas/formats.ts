export const formats = {
  wide: { width: 1920, height: 1080, label: "Horizontal · 1080p" },
  portrait: { width: 1080, height: 1920, label: "Vertical · 9:16" },
  uhd: { width: 3840, height: 2160, label: "Horizontal · 4K UHD" },
} as const;
export type Format = keyof typeof formats;
