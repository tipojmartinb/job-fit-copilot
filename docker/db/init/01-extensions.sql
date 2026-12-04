-- Runs once, when the database volume is created for the first time.
-- Enables pgvector so tables can store embeddings in `vector(n)` columns.
CREATE EXTENSION IF NOT EXISTS vector;
