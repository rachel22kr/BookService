import { Migration } from "./Migration";

export const IntegratePrivateMemos: Migration = {
  id: "20261128120000_IntegratePrivateMemos",
  up: [
    `ALTER TABLE "PrivateBookMemos" ADD COLUMN "ClientId" text,
      ADD COLUMN "UpdatedAt" timestamptz NOT NULL DEFAULT now()`,
    `CREATE UNIQUE INDEX "IX_PrivateBookMemos_ClientId" ON "PrivateBookMemos" ("UserId", "BookId", "ClientId")`,
    `CREATE TABLE "PrivateBookMemoDrafts" (
      "UserId" integer NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
      "BookId" integer NOT NULL REFERENCES "Books"("Id") ON DELETE CASCADE,
      "Version" integer NOT NULL DEFAULT 0,
      "Draft" jsonb,
      PRIMARY KEY ("UserId", "BookId")
    )`,
    `CREATE TABLE IF NOT EXISTS "ReviewSubmissions" (
      "UserId" integer NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
      "RequestId" uuid NOT NULL, "Payload" jsonb NOT NULL, "Result" jsonb NOT NULL,
      PRIMARY KEY ("UserId", "RequestId")
    )`,
    // Import the other branch's saved data without dropping its source table.
    `DO $$ BEGIN
      IF to_regclass('"PrivateMemoStates"') IS NOT NULL THEN
        INSERT INTO "PrivateBookMemos" ("UserId", "BookId", "Content", "Page", "ClientId")
        SELECT s."UserId", s."BookId", m->>'content',
          CASE WHEN (m->>'page') ~ '^[0-9]{1,9}$' AND (m->>'page')::integer > 0 THEN (m->>'page')::integer END,
          'juyoung:' || COALESCE(m->>'id', ord::text)
        FROM "PrivateMemoStates" s,
          jsonb_array_elements(s."Data"->'memos') WITH ORDINALITY AS entry(m, ord)
        WHERE btrim(COALESCE(m->>'content', '')) <> ''
        ON CONFLICT ("UserId", "BookId", "ClientId") DO NOTHING;
        INSERT INTO "PrivateBookMemoDrafts" ("UserId", "BookId", "Version", "Draft")
        SELECT "UserId", "BookId", "Version", NULLIF("Data"->'draft', 'null'::jsonb)
        FROM "PrivateMemoStates" ON CONFLICT DO NOTHING;
        UPDATE "PrivateBookMemoDrafts" d SET "Draft" = jsonb_set(d."Draft", '{id}',
          to_jsonb(COALESCE((SELECT m."Id"::text FROM "PrivateBookMemos" m
            WHERE m."UserId" = d."UserId" AND m."BookId" = d."BookId"
              AND m."ClientId" = 'juyoung:' || (d."Draft"->>'id')), 'draft')))
        WHERE d."Draft" IS NOT NULL;
      END IF;
    END $$`,
  ],
  // This migration consolidates user data; automatic rollback would lose drafts.
  down: [],
};
