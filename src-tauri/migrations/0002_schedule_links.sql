-- Phase 2: link schedule-generated sessions to their schedule and local date, so that
-- generation is idempotent and a deleted day is not regenerated.
ALTER TABLE sessions ADD COLUMN schedule_id INTEGER REFERENCES schedules(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN schedule_date TEXT;
CREATE UNIQUE INDEX idx_sessions_schedule ON sessions(schedule_id, schedule_date) WHERE schedule_id IS NOT NULL;
CREATE INDEX idx_sessions_ended_at ON sessions(ended_at);

-- First local date a schedule generates sessions for.
ALTER TABLE schedules ADD COLUMN starts_on TEXT NOT NULL DEFAULT '1970-01-01';
