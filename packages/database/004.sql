CREATE INDEX folders_owner_parent_name
  ON folders (owner_id, parent_id, lower(name), id);
