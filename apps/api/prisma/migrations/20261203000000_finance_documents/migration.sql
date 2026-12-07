-- CreateTable
CREATE TABLE "finance_documents" (
    "id" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "finance_documents_file_key_key" ON "finance_documents"("file_key");

-- CreateIndex
CREATE INDEX "finance_documents_uploaded_by_created_at_idx" ON "finance_documents"("uploaded_by", "created_at");


ALTER TABLE "finance_documents" ADD CONSTRAINT "finance_documents_size_positive" CHECK ("file_size" > 0);

-- Proof files are evidence: their record never changes and is never removed.
CREATE OR REPLACE FUNCTION finance_documents_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'finance_documents rows cannot be changed or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finance_documents_guard_trg
  BEFORE UPDATE OR DELETE ON "finance_documents"
  FOR EACH ROW EXECUTE FUNCTION finance_documents_guard();
