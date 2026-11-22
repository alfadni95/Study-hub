-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Resource" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lectureId" TEXT,
    "courseId" TEXT,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "url" TEXT,
    "fileId" TEXT,
    "pdfFileId" TEXT,
    "pdfOptimizedAt" DATETIME,
    "videoFileId" TEXT,
    "posterFileId" TEXT,
    "durationSec" REAL,
    "progress" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Resource_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Resource_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Resource_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Resource_pdfFileId_fkey" FOREIGN KEY ("pdfFileId") REFERENCES "StoredFile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Resource_videoFileId_fkey" FOREIGN KEY ("videoFileId") REFERENCES "StoredFile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Resource_posterFileId_fkey" FOREIGN KEY ("posterFileId") REFERENCES "StoredFile" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Resource" ("createdAt", "durationSec", "error", "fileId", "id", "kind", "label", "lectureId", "pdfFileId", "pdfOptimizedAt", "position", "posterFileId", "progress", "status", "url", "videoFileId") SELECT "createdAt", "durationSec", "error", "fileId", "id", "kind", "label", "lectureId", "pdfFileId", "pdfOptimizedAt", "position", "posterFileId", "progress", "status", "url", "videoFileId" FROM "Resource";
DROP TABLE "Resource";
ALTER TABLE "new_Resource" RENAME TO "Resource";
CREATE INDEX "Resource_lectureId_position_idx" ON "Resource"("lectureId", "position");
CREATE INDEX "Resource_courseId_position_idx" ON "Resource"("courseId", "position");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
