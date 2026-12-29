import api from "./api.js";
import { projectError } from "../../../shared/projects.mjs";

export const projectPath = id => "/projects/" + encodeURIComponent(id);

export async function saveProject(id, fields, client = api) {
  const error = projectError(fields, Boolean(id));
  if (error) throw new Error(error);
  const response = id ? await client.patch(projectPath(id), fields) : await client.post("/projects", fields);
  return response.data.data.project;
}

export async function deleteProject(id, detach, client = api) {
  await client.delete(projectPath(id));
  detach(id);
}

export function mergePage(previous, next) {
  return [...new Map([...previous, ...next].map(item => [item.id, item])).values()];
}
