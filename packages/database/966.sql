DELETE FROM chase_knowledge_entries
WHERE batch = 'J' AND category = 'media' AND intent = 'creative_studio';

DELETE FROM feature_flags
WHERE key IN ('maintenance:creative', 'maintenance:creativePremium', 'access:photos.creativeStudio');

-- This optional table is not present in every schema generation.
-- This optional table is not present in every schema generation.
DO $guard$
BEGIN
  IF to_regclass('public.account_feature_overrides') IS NOT NULL THEN
    DELETE FROM account_feature_overrides
    WHERE feature_key = 'photos.creativeStudio';
  END IF;
END
$guard$;
