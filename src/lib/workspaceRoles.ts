import type { AppRole } from "@/types";

export const roleLabels: Record<AppRole, string> = {
  consumer: "Customer",
  admin: "Administrator",
  merchant: "Merchant",
  driver: "Driver",
  influencer: "Creator",
  restaurateur: "Restaurateur",
  passenger: "Passenger",
  fleet_manager: "Fleet manager",
  service_provider: "Service provider",
  lease_owner: "Lease owner",
  lessee: "Lessee",
};

export type TeamWorkspace = "pos" | "fulfilment_staff" | "fulfilment_client" | "xixlv_staff";

export const additionalDashboard = (roles: readonly AppRole[]) => {
  if (roles.includes("lease_owner")) return "/lease/my-assets";
  if (roles.includes("service_provider")) return "/hire/provider";
  if (roles.includes("fleet_manager")) return "/fleet/dashboard";
  return undefined;
};
