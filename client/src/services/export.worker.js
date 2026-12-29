import { generateFile } from "./exportFormats.js";

self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await generateFile(data.snapshot, data.format));
  } catch {
    self.postMessage(null);
  }
};
