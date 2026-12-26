ALTER TABLE sign_signatures DROP CONSTRAINT IF EXISTS sign_signatures_signature_method_check;
ALTER TABLE sign_signatures ADD CONSTRAINT sign_signatures_signature_method_check CHECK(signature_method IN ('typed','drawn'));
