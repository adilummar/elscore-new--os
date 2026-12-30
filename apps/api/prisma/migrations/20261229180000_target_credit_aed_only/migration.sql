-- Sales targets are in AED. Rupee payments were added to them as if they were dirhams.
-- The payments themselves (collections, receipts, ledger entries) are not touched.
DELETE FROM "target_credit_ledger" t
USING "collections" c
WHERE c."id" = t."collection_id" AND c."currency" <> 'AED';
