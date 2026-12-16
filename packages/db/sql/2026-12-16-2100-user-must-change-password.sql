-- A password staff chose (creating a client's account or resetting it) is known to them, so an approval confirmed
-- with it proves little. The flag makes the app ask the client for a new password first, and refuses an approval
-- until then; changing it oneself clears it. Portal staff are not flagged yet.
-- Expand only: one column with a default, false for every existing account (nobody is asked to change a password
-- they already have). Run it BEFORE the code: the new code names the column. Safe to run twice.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "must_change_password" boolean DEFAULT false NOT NULL;
