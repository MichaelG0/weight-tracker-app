export interface WeightImportResult {
  added: number;
  skipped: number; // rows whose calendar day already had an entry
}
