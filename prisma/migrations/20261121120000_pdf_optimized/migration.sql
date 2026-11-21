-- When the viewed PDF of a document was made smaller for phones (or that was tried).
ALTER TABLE "Resource" ADD COLUMN "pdfOptimizedAt" DATETIME;
