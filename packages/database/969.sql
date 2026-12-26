-- Align published free-storage guidance with the 20 GB account allowance.
UPDATE chase_knowledge_entries
SET answer = 'Creating a OneDock account is free. Every new free account includes 20 GB of free cloud storage. Some optional plans and features may have separate prices.'
WHERE batch = 'B' AND category = 'registration' AND intent = 'free_account';

UPDATE chase_knowledge_entries
SET answer = 'The OneDock free account includes 20 GB of cloud storage. Your current allowance and usage are shown in Drive storage usage.'
WHERE batch = 'C' AND category = 'storage' AND intent = 'free_storage';

UPDATE chase_knowledge_entries
SET answer = 'The published account plan configuration includes 20 GB for Free, 100 GB for Starter, 500 GB for Plus, 1 TB for Premium and 2 TB for Ultimate. Your actual allowance is shown in Drive usage and can depend on your active subscription or an account-specific quota.'
WHERE batch = 'C' AND category = 'storage' AND intent = 'storage_plans';
