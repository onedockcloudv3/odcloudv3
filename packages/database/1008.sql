-- Signing is an optional module. Apply its signature-method constraint only
-- when the module's base table exists in this installation.
DO $$
BEGIN
  IF to_regclass('public.sign_signatures') IS NOT NULL THEN
    ALTER TABLE sign_signatures DROP CONSTRAINT IF EXISTS sign_signatures_signature_method_check;
    ALTER TABLE sign_signatures
      ADD CONSTRAINT sign_signatures_signature_method_check
      CHECK (signature_method IN ('typed','drawn'));
  END IF;
END
$$;
