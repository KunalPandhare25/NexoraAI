# Installed technology inventory

[Setup](../../README.md#run-locally) · [Client manifest](../../client/package.json) · [Server manifest](../../server/package.json)

Versions below are installed direct packages checked against the two lockfiles. npm 11.20.0 and Node.js 26.13.1 were present during documentation review. The client and server use JavaScript ES modules. Vite and Oxlint declare Node ^20.19.0 or >=22.12.0, the Google SDK and Helmet require >=22, and pdfjs-dist requires >=22.13.0. Use the verified Node version for the worker permission flags and benchmark hooks. A package engine floor does not guarantee whole-project compatibility.

| Client packages | Role |
| --- | --- |
| react and react-dom 19.3.1, react-router-dom 7.18.8 | Component tree, browser routes, Context providers and deferred loading |
| axios 1.22.0, native fetch | JSON transport, credential restoration and streamed responses |
| @dnd-kit/core 6.3.1, lucide-react 1.94.0 | Pointer and keyboard movement, interface icons |
| react-markdown 10.1.0, remark-gfm 4.0.1, react-syntax-highlighter 16.1.2 | Markdown, tables and deferred code highlighting |
| unified 11.0.5, remark-parse 11.0.0, remark-stringify 11.0.0, pdfmake 0.2.23 | Parse and serialize export text, create PDFs in a browser worker |
| recharts 3.11.3 | Administrative charts |
| vite 8.4.4, @vitejs/plugin-react 6.3.1, oxlint 1.98.0 | Development server, split production bundles and lint |
| @types/react 19.3.4, @types/react-dom 19.3.0 | Development type declarations |

| Server packages | Role |
| --- | --- |
| express 5.3.0, dotenv 18.0.10, morgan 1.12.1 | Routing, environment loading and restricted access logging |
| mongoose 9.13.6 | MongoDB schemas, indexes, sessions and aggregation. Verified with MongoDB 8.0.17. |
| @google/genai 3.12.0 | Server-only Gemini generation and streaming |
| bcryptjs 3.0.3, jsonwebtoken 9.0.3, cookie-parser 1.4.7 | Password verification, JWTs and session cookies |
| helmet 9.0.0, cors 2.8.6, express-rate-limit 8.7.6, express-validator 7.3.2 | API headers, browser origin rules, local quotas and request checks |
| multer 2.5.0, csv-parse 7.0.3, pdfjs-dist 6.5.438, saxes 6.0.0, yauzl 3.4.0 | Memory-backed uploads, CSV and PDF text extraction, XML and ZIP processing for DOCX |
| nodemon 3.1.11, mingo 7.2.8 | Development restart and in-process MongoDB query simulation |

Node's test runner and strict assertions run both suites. Playwright and Edge were supplied externally for browser tests. Node perf_hooks, process statistics and browser measurements support profiling. Docker, Compose and Nginx support the [local container workflow](../deployment/docker.md). The [release review](../deployment/final-release-plan.md) separates private staging from proposed AWS checks.
