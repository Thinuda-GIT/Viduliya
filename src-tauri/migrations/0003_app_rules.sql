-- Phase 3: default app-to-purpose rules (editable in Settings; only used when the user
-- turns on foreground-app tagging, which is off by default).
INSERT OR IGNORE INTO app_rules (process_name, purpose_id)
SELECT r.process_name, p.id FROM (
  SELECT 'code.exe' AS process_name, 'Work' AS purpose UNION ALL
  SELECT 'winword.exe', 'Work' UNION ALL
  SELECT 'excel.exe', 'Work' UNION ALL
  SELECT 'powerpnt.exe', 'Work' UNION ALL
  SELECT 'outlook.exe', 'Work' UNION ALL
  SELECT 'teams.exe', 'Work' UNION ALL
  SELECT 'ms-teams.exe', 'Work' UNION ALL
  SELECT 'zoom.exe', 'Work' UNION ALL
  SELECT 'vlc.exe', 'Entertainment' UNION ALL
  SELECT 'spotify.exe', 'Entertainment' UNION ALL
  SELECT 'netflix.exe', 'Entertainment' UNION ALL
  SELECT 'steam.exe', 'Gaming' UNION ALL
  SELECT 'epicgameslauncher.exe', 'Gaming' UNION ALL
  SELECT 'chrome.exe', 'Browsing' UNION ALL
  SELECT 'msedge.exe', 'Browsing' UNION ALL
  SELECT 'firefox.exe', 'Browsing' UNION ALL
  SELECT 'brave.exe', 'Browsing' UNION ALL
  SELECT 'opera.exe', 'Browsing'
) r JOIN purposes p ON p.name = r.purpose AND p.is_default = 1;

CREATE INDEX IF NOT EXISTS idx_meter_readings_read_at ON meter_readings(read_at);
