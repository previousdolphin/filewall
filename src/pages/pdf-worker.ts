/// <reference lib="webworker" />
// The PDF library's own thread. The build for older browsers: the other one needs parts of JavaScript that Safari only has since 2026.
import "../older.ts";
import "pdfjs-dist/legacy/build/pdf.worker.min.mjs";
