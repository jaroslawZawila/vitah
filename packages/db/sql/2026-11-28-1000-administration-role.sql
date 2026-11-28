-- The Administración staff role: formalises and records purchases and sales, never takes a technical decision.
-- A new enum value cannot be used in the transaction that adds it, so nothing here uses it.
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'administration' BEFORE 'client';
