-- Batch B: indexed metadata search and owner-scoped duplicate lookup.
CREATE INDEX IF NOT EXISTS music_track_metadata_search_idx
 ON music_track_metadata USING GIN (
   to_tsvector('simple',
     coalesce(tags->>'title','') || ' ' || coalesce(tags->>'artist','') || ' ' ||
     coalesce(tags->>'album','') || ' ' || coalesce(tags->>'albumArtist','') || ' ' ||
     coalesce(tags->>'genre','') || ' ' || coalesce(tags->>'year','')
   )
 );
CREATE INDEX IF NOT EXISTS file_versions_owner_content_hash_idx
 ON file_versions(owner_id, content_sha256)
 WHERE content_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS files_music_active_owner_id_idx
 ON files(owner_id, id)
 WHERE deleted_at IS NULL;
