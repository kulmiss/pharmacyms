-- To find fast where the products of a batch were sent (a corrected buying price follows them).
CREATE INDEX "TransferLine_batchId_idx" ON "TransferLine"("batchId");
