export interface WeightEntryDB {
  id: number;
  weight_kg: number;
  logged_at: string; // ISO-8601
  notes?: string;
}
