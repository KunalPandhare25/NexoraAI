import { registerHooks } from "node:module";

if (process.env.NODE_ENV !== "development" || process.env.GEMINI_API_KEY !== "fixture-only" ||
    process.env.MONGODB_URI !== "mongodb://fixture:27017/nexora_test?replicaSet=rs0")
  throw new Error("Mock provider requires the disposable fixture");

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "@google/genai") return next(specifier, context);
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(`
      export class GoogleGenAI {
        models = {
          async generateContent() { return { text: "Fixture answer" }; },
          async *generateContentStream() {
            yield { text: "Fixture " };
            await new Promise(resolve => setTimeout(resolve, 650));
            yield { text: "answer" };
          }
        };
      }
    `) };
  },
});
