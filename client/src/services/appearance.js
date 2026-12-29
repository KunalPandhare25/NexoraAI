export const defaults = { theme: "light", scale: 100, text: 15 };
export const interfaceScales = [90, 100, 110, 125, 150];
export const textSizes = [14, 15, 17];

export function readAppearance() {
  try {
    const theme = localStorage.getItem("nexora-theme");
    const scale = Number(localStorage.getItem("nexora-scale"));
    const text = Number(localStorage.getItem("nexora-text"));
    return {
      theme: ["light", "dark", "system"].includes(theme) ? theme : defaults.theme,
      scale: interfaceScales.includes(scale) ? scale : defaults.scale,
      text: textSizes.includes(text) ? text : defaults.text,
    };
  } catch {
    return defaults;
  }
}
