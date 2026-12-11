-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_StudyPack" (
    "lectureId" TEXT NOT NULL PRIMARY KEY,
    "objectives" TEXT,
    "summary" TEXT,
    "boardHtml" TEXT,
    "quiz" TEXT,
    "flashcards" TEXT,
    "mindmapHtml" TEXT,
    "infographicFileId" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudyPack_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyPack_infographicFileId_fkey" FOREIGN KEY ("infographicFileId") REFERENCES "StoredFile" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_StudyPack" ("boardHtml", "flashcards", "lectureId", "objectives", "quiz", "summary", "updatedAt") SELECT "boardHtml", "flashcards", "lectureId", "objectives", "quiz", "summary", "updatedAt" FROM "StudyPack";
DROP TABLE "StudyPack";
ALTER TABLE "new_StudyPack" RENAME TO "StudyPack";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
