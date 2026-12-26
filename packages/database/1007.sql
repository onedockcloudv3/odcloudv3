-- Repair portable Windows installer metadata table if it is missing in an existing deployment.
CREATE TABLE IF NOT EXISTS windows_drive_portable_downloads (LIKE windows_drive_downloads INCLUDING ALL);
