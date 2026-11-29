import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";

export type XixlvRole = "marketplace" | "finance" | "compliance" | "auditor";
export type RateKind = "annual_simple" | "fixed_term";

export interface Product {
  id: string;
  name: string;
  status: string | null;
  tagged: boolean | null;
  in_catalogue: boolean;
  updated_at: string | null;
}
export interface Batch {
  id: string;
  name: string;
  product_id: string;
  cap_cents: number;
  other_funds_cents: number;
}
export interface Offer {
  offer_id: string;
  batch_id: string;
  version: number;
  author_id: string;
  product_snapshot: { name: string; url: string; status: string; source_updated_at: string };
  terms: Record<string, string>;
  term_days: number;
  rate_kind: RateKind;
  rate_bps: number;
  reviews: { role: "finance" | "compliance"; approved: boolean; note: string }[];
}

export interface Workspace {
  super: boolean;
  roles: XixlvRole[];
  products: Product[];
  batches: Batch[];
  offers: Offer[];
  audit: { id: number; actor_id: string; action: string; target_id: string; created_at: string; details: Record<string, unknown> }[];
}
// The internal schema is accessed through guarded RPCs only.
const client = supabase as unknown as SupabaseClient;
export async function xixlvRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function zar(cents: string | number) {
  const amount = BigInt(cents);
  return `R${(amount / 100n).toLocaleString("en-ZA")}.${(amount % 100n).toString().padStart(2, "0")}`;
}

export const localDate = (value: string) =>
  new Date(value).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short" });
