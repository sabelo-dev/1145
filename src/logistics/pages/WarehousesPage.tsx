import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLogisticsAuth } from "../auth/LogisticsAuth";
import { EmptyState, PageHeader } from "../components/common";
import { code128Svg } from "../lib/barcode";
import { db } from "../lib/db";
import { useHubs } from "../lib/queries";

const locationKinds = {
  receiving: "Receiving",
  storage: "Storage bin",
  staging: "Staging",
  quarantine: "Quarantine",
  dispatch: "Dispatch bay",
};

type LocationKind = keyof typeof locationKinds;
type Location = {
  id: string;
  code: string;
  kind: LocationKind;
  capacity_units: number | null;
  active: boolean;
  barcode: string;
};

export default function WarehousesPage() {
  const { role, session } = useLogisticsAuth();
  const owner = role === "owner";
  const userId = session?.user.id;
  const hubs = useHubs();
  const [selected, setSelected] = useState("");
  const membership = useQuery({
    queryKey: ["fulfilment", "hub-assignment", userId],
    enabled: role === "hub_operator" && !!userId,
    queryFn: async () => {
      const { data, error } = await db.from("logistics_members").select("hub_id")
        .eq("user_id", userId).eq("is_active", true).maybeSingle();
      if (error) throw error;
      return (data?.hub_id as string | null) ?? null;
    },
  });
  const warehouses = (hubs.data ?? []).filter((hub) =>
    hub.hub_type === "warehouse" && (owner || hub.id === membership.data),
  );
  const warehouse = warehouses.find((hub) => hub.id === selected) ?? warehouses[0];

  if (role !== "owner" && role !== "hub_operator") return <Navigate to="/" replace />;

  return (
    <div>
      <PageHeader title="Warehouses" description="Configure receiving, storage and dispatch locations inside your warehouses."
        actions={owner && <Button asChild variant="outline"><Link to="/hubs">Manage facilities</Link></Button>} />
      {(hubs.isError || membership.isError) ? <p role="alert">Could not load warehouses.</p>
        : (hubs.isPending || (!owner && membership.isPending)) ? <p role="status">Loading warehouses...</p>
        : !warehouse ? <EmptyState icon={<Warehouse />} title="No warehouses available"
            description={owner ? "Add a warehouse in Manage facilities." : "Ask an owner to assign you to a warehouse."} />
        : <>
          <Label htmlFor="warehouse">Warehouse</Label>
          <select id="warehouse" value={warehouse.id} onChange={(event) => setSelected(event.target.value)}
            className="block w-full sm:w-80 mt-1 mb-5 rounded-md border bg-background p-2 text-sm">
            {warehouses.map((hub) => <option key={hub.id} value={hub.id}>{hub.name} ({hub.code}){hub.is_active ? "" : " — inactive"}</option>)}
          </select>
          <WarehouseLocations key={warehouse.id} hubId={warehouse.id} userId={userId} owner={owner} warehouseActive={warehouse.is_active} />
        </>}
    </div>
  );
}

function WarehouseLocations({ hubId, userId, owner, warehouseActive }: {
  hubId: string; userId?: string; owner: boolean; warehouseActive: boolean;
}) {
  const client = useQueryClient();
  const key = ["fulfilment", "locations", userId, hubId];
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<LocationKind>("storage");
  const [capacity, setCapacity] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const locations = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await db.from("fulfilment_locations")
        .select("id,code,kind,capacity_units,active,barcode").eq("hub_id", hubId).order("code");
      if (error) throw error;
      return data as Location[];
    },
  });
  const create = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("fulfilment_create_location", {
        p_id: requestId, p_hub_id: hubId, p_code: code, p_kind: kind,
        p_capacity_units: capacity === "" ? null : Number(capacity),
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setCode("");
      setCapacity("");
      setRequestId(crypto.randomUUID());
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const update = useMutation({
    mutationFn: async (location: Location) => {
      const { error } = await db.rpc("fulfilment_set_location_active", { p_id: location.id, p_active: !location.active });
      if (error) throw error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <section className="space-y-4" aria-label="Warehouse locations">
      {owner && warehouseActive && <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <fieldset disabled={create.isPending} className="contents">
          <div><Label htmlFor="location-code">Location code</Label>
            <Input id="location-code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())}
              required maxLength={32} pattern="[A-Z0-9][A-Z0-9_\-]{0,31}" placeholder="A1-B04" /></div>
          <div><Label htmlFor="location-kind">Type</Label>
            <select id="location-kind" value={kind} onChange={(event) => setKind(event.target.value as LocationKind)}
              className="block h-10 rounded-md border bg-background px-3 text-sm">
              {Object.entries(locationKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></div>
          <div><Label htmlFor="location-capacity">Unit capacity (optional)</Label>
            <Input id="location-capacity" type="number" min={1} max={2147483647} value={capacity}
              onChange={(event) => setCapacity(event.target.value)} /></div>
          <Button type="submit">{create.isPending ? "Adding..." : "Add location"}</Button>
        </fieldset>
      </form>}
      {create.isError && <p role="alert" className="text-sm text-destructive">
        {"code" in create.error && create.error.code === "23505" ? "This location or request ID is already in use." : "Could not add the location."}
      </p>}
      {update.isError && <p role="alert" className="text-sm text-destructive">Could not update the location.</p>}
      {locations.isPending ? <p role="status">Loading locations...</p>
        : locations.isError ? <p role="alert">Could not load warehouse locations.</p>
        : locations.data.length === 0 ? <EmptyState title="No locations yet" />
        : <ul className="grid gap-3 md:grid-cols-2">
          {locations.data.map((location) => (
            <li key={location.id} className="min-w-0 rounded-lg border bg-card p-4 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{location.code}</h2>
                  <p className="text-sm text-muted-foreground">{locationKinds[location.kind]} · {location.active && warehouseActive ? "Active" : "Inactive"}</p>
                </div>
                {owner && (warehouseActive || location.active) && <Button variant="outline" size="sm"
                  aria-label={`${location.active ? "Deactivate" : "Activate"} ${location.code}`}
                  disabled={update.isPending} onClick={() => update.mutate(location)}>
                  {location.active ? "Deactivate" : "Activate"}
                </Button>}
              </div>
              {location.capacity_units !== null && <p className="text-sm">Capacity: {location.capacity_units.toLocaleString()} units</p>}
              <img className="block max-w-full" alt={`Barcode for ${location.code}: ${location.barcode}`}
                src={`data:image/svg+xml,${encodeURIComponent(code128Svg(location.barcode, { module: 1 }))}`} />
            </li>
          ))}
        </ul>}
    </section>
  );
}
