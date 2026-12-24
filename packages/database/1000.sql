-- Office pages moved from /docs to /office.
UPDATE chase_knowledge_entries
SET answer = replace(answer, '/docs', '/office')
WHERE answer LIKE '%/docs%';
