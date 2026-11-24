import { Migration } from "./Migration";

export const AddPrivateMemos: Migration = {
  id: "20261124120000_AddPrivateMemos",
  up: [
    `CREATE TABLE "PrivateMemoStates" (
      "UserId" integer NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
      "BookId" integer NOT NULL REFERENCES "Books"("Id") ON DELETE CASCADE,
      "Version" integer NOT NULL DEFAULT 0,
      "Data" jsonb NOT NULL DEFAULT '{"memos":[],"draft":null}',
      PRIMARY KEY ("UserId", "BookId")
    )`,
    `CREATE TABLE "ReviewSubmissions" (
      "UserId" integer NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
      "RequestId" uuid NOT NULL,
      "Payload" jsonb NOT NULL,
      "Result" jsonb NOT NULL,
      PRIMARY KEY ("UserId", "RequestId")
    )`,
  ],
  down: ['DROP TABLE "ReviewSubmissions"', 'DROP TABLE "PrivateMemoStates"'],
};
