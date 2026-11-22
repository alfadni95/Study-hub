-- During the deploy of 20261122120000_pdf_reoptimize the previous version of the site (still running
-- side by side) took 3 of the jobs and wrote them with Ghostscript's broken fast web view again.
-- Every version that can run now repairs PDFs with qpdf, so queue every document once more.
UPDATE "Resource" SET "pdfOptimizedAt" = NULL WHERE "pdfOptimizedAt" IS NOT NULL;
