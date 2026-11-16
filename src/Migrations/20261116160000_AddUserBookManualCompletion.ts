import { Migration } from "./Migration";

export const AddUserBookManualCompletion: Migration = {
  id: "20261116160000_AddUserBookManualCompletion",
  up: ['ALTER TABLE "UserBooks" ADD COLUMN "CompletedManually" boolean NOT NULL DEFAULT false;'],
  down: ['ALTER TABLE "UserBooks" DROP COLUMN "CompletedManually";'],
};
