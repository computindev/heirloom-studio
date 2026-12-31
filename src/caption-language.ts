export function captionLabel(language?: "en" | "es") {
  return language === "en"
    ? "English"
    : language === "es"
      ? "Español"
      : "Subtítulos";
}
