export const projectIcons = ["folder", "briefcase", "book", "code", "rocket", "heart"];
export const projectColors = ["violet", "blue", "teal", "amber", "rose"];
export const instructionLimit = 4000;

export const normalizeName = name => name.normalize("NFKC").trim().replace(/\s+/gu, " ");
export const projectKey = name => normalizeName(name).toLowerCase();

export function projectError(input, partial = false) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !Object.keys(input).length || Object.keys(input).some(key =>
        !["name", "description", "icon", "color"].includes(key) || typeof input[key] !== "string"))
    return "Provide valid project fields.";
  if (!partial || Object.hasOwn(input, "name")) {
    if (!input.name || !normalizeName(input.name) || normalizeName(input.name).length > 80)
      return "Enter a project name of 1 to 80 characters.";
  }
  if (input.description?.trim().length > 500) return "Use at most 500 characters for the description.";
  if (input.icon !== undefined && !projectIcons.includes(input.icon)) return "Choose a valid icon.";
  if (input.color !== undefined && !projectColors.includes(input.color)) return "Choose a valid color.";
  return "";
}
