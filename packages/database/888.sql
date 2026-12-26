-- Rebrand subscription labels shown to existing customers.
-- Migration ordering reserves 888 for post-foundation data updates.
UPDATE central_subscription_plans
SET name = replace(name, 'Zunko', 'OneDock')
WHERE name LIKE 'Zunko%';
