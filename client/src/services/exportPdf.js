import pdfMake from "pdfmake/build/pdfmake.js";
import fonts from "pdfmake/build/vfs_fonts.js";

pdfMake.addVirtualFileSystem(fonts);

const styles = {
  user: { color: "#2058a6", bold: true, margin: [0, 14, 0, 5] },
  assistant: { color: "#6543b2", bold: true, margin: [0, 14, 0, 5] },
  heading: { fontSize: 14, bold: true },
  attachment: { color: "#536582", fontSize: 9 },
  code: { background: "#edf1f7", fontSize: 9, preserveLeadingSpaces: true },
};

// Give even uninterrupted identifiers wrap opportunities on an A4 page.
function wrap(text) {
  return text.replace(/\t/g, "    ").replace(/(\S{24})(?=\S)/gu, "$1\u200b");
}

export function renderPdf(title, date, entries) {
  const document = {
    pageSize: "A4",
    pageMargins: [46, 50, 46, 52],
    defaultStyle: { color: "#18243d", fontSize: 11, lineHeight: 1.25 },
    footer: page => ({ text: "Nexora AI   /   " + page, alignment: "center", color: "#536582", fontSize: 9 }),
    content: [
      { text: "NEXORA AI", color: "#6543b2", bold: true },
      { text: wrap(title), bold: true, fontSize: 19, margin: [0, 6, 0, 4] },
      { text: date, color: "#536582", fontSize: 9 },
      ...entries.filter(entry => entry.text).map(({ type, text }) => ({
        text: wrap(text), margin: [0, 2, 0, 5], ...styles[type],
      })),
    ],
  };
  return new Promise(resolve => pdfMake.createPdf(document).getBuffer(bytes =>
    resolve(new Blob([bytes], { type: "application/pdf" }))));
}
