import { DocumentError, extract } from "./extract.js";

process.once("message", async ({ bytes, ext, max }) => {
  let result;
  try {
    result = { pages: await extract(bytes, ext, max) };
  } catch (error) {
    result = { error: error instanceof DocumentError ? error.message : "Invalid, encrypted or unsupported document content." };
  } finally {
    bytes.fill(0);
  }
  process.send(result, () => process.exit(0));
});
