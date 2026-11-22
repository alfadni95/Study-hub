-- PDFs optimized before 2026-11-22 used Ghostscript's fast web view, which wrote a broken index
-- (pdf.js coped, other readers lost pages). Optimize every document again: it is repaired with qpdf.
UPDATE "Resource" SET "pdfOptimizedAt" = NULL WHERE "pdfOptimizedAt" IS NOT NULL;
