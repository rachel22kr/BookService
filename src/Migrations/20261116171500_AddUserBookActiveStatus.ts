import { Migration } from "./Migration";

export const AddUserBookActiveStatus: Migration = {
  id: "20261116171500_AddUserBookActiveStatus",
  up: [
    `ALTER TABLE "UserBooks" ADD COLUMN "ActiveStatusOverride" text
      CHECK ("ActiveStatusOverride" IN ('NotStarted', 'Reading'));`,
  ],
  down: ['ALTER TABLE "UserBooks" DROP COLUMN "ActiveStatusOverride";'],
};
