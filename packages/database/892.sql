CREATE OR REPLACE FUNCTION audit_playlist_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; actor uuid; msg text;
BEGIN
 IF current_setting('zunko.playlist_collaboration',true)='on' THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='media_playlists' THEN
   IF TG_OP='DELETE' THEN RETURN NULL; END IF;
   IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'modified_at')=(to_jsonb(OLD)-'modified_at') THEN RETURN NULL; END IF;
   pid:=NEW.id; actor:=NEW.owner_id; msg:=CASE WHEN TG_OP='INSERT' THEN 'Playlist created' ELSE 'Playlist settings updated' END;
 ELSE
   IF TG_OP='DELETE' THEN pid:=OLD.playlist_id; actor:=OLD.owner_id; ELSE pid:=NEW.playlist_id; actor:=NEW.owner_id; END IF;
   IF NOT EXISTS(SELECT 1 FROM media_playlists WHERE id=pid) THEN RETURN NULL; END IF;
   msg:=CASE TG_OP WHEN 'INSERT' THEN 'Track added' WHEN 'DELETE' THEN 'Track removed' ELSE 'Track order updated' END;
 END IF;
 INSERT INTO playlist_collaboration_activity(playlist_id,actor_id,action) VALUES(pid,actor,msg);
 INSERT INTO playlist_collaboration_notifications(user_id,playlist_id,message) SELECT user_id,pid,msg FROM playlist_collaborators WHERE playlist_id=pid AND accepted AND following AND user_id<>actor;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_playlist_settings ON media_playlists;
CREATE TRIGGER audit_playlist_settings AFTER INSERT OR UPDATE ON media_playlists FOR EACH ROW EXECUTE FUNCTION audit_playlist_change();
DROP TRIGGER IF EXISTS audit_playlist_items ON media_playlist_items;
CREATE TRIGGER audit_playlist_items AFTER INSERT OR UPDATE OR DELETE ON media_playlist_items FOR EACH ROW EXECUTE FUNCTION audit_playlist_change();
