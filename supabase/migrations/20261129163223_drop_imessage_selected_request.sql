ALTER TABLE "app"."imessage_bindings"
  DROP CONSTRAINT "imessage_bindings_selected_request_id_fkey";

ALTER TABLE "app"."imessage_bindings"
  DROP COLUMN "selected_request_id";
