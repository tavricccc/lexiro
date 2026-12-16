-- Textbook-style related entries (phrases, derivatives, synonyms, antonyms) on each headword.
ALTER TABLE words ADD COLUMN relations TEXT NOT NULL DEFAULT '[]';
