export interface WeightEntry {
  id: number;
  date: string; // ISO-8601
  dateMs: number; // local ms
  weight: number; // scale weight in user unit
  trend: number; // EWMA in user unit
  notes?: string;
}
