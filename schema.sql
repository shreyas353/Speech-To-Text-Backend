-- Run this manually if you prefer: psql -U postgres -d speech_to_text -f schema.sql

CREATE TABLE IF NOT EXISTS transcriptions (
  id SERIAL PRIMARY KEY,
  file_url TEXT,
  transcription TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);