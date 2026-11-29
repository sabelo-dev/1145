import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarDays, Check, Compass, Heart, Layers, Package, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { notifyWishlistChanged } from "@/contexts/WishlistContext";
import { useAuth } from "@/contexts/AuthContext";
import { getAppUrl } from "@/lib/appUrl";
import { isNative, openExternal } from "@/lib/native";
import { localDate, xixlvRpc } from "@/services/xixlv";

type Product = {
  id: string; name: string; slug: string; category: string | null;
  image_url: string | null; description: string | null; discovered: boolean; saved?: boolean;
};
const filters = [
  { id: "all", label: "All products", empty: "No matching products." },
  { id: "remaining", label: "Undiscovered", empty: "No undiscovered products match." },
  { id: "collected", label: "My collection", empty: "No collected products match." },
  { id: "saved", label: "Saved", empty: "Save products you like to find them here." },
] as const;
type Filter = typeof filters[number]["id"];

type Explore = {
  spotlight?: Product | null;
  daily_complete: boolean; daily_reset_at: string; has_undiscovered: boolean;
  products: Product[]; has_more: boolean; discovery_count: number; category_count: number; xp: number;
};

export default function XixlvExplorePage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Product | null>(null);
  const [openingError, setOpeningError] = useState(false);
  const prefix = ["xixlv-explore", user?.id];
  const explore = useQuery({
    queryKey: [...prefix, search, page, filter],
    queryFn: () => xixlvRpc<Explore>("xixlv_explore_challenges", { p_search: search.trim(), p_offset: page * 18, p_filter: filter }),
    refetchInterval: 60_000,
  });
  const discovery = useMutation({
    mutationFn: (product: Product) => xixlvRpc("xixlv_discover_product", { p_product: product.id }),
    onSuccess: async (_, product) => {
      setSelected((current) => current?.id === product.id ? { ...current, discovered: true } : current);
      await client.invalidateQueries({ queryKey: prefix });
    },
  });
  const save = useMutation({
    mutationFn: async (product: Product) => {
      if (!user) throw new Error("Sign in to save products.");
      const result = product.saved
        ? await supabase.from("wishlists").delete().eq("user_id", user.id).eq("product_id", product.id)
        : await supabase.from("wishlists").upsert({ user_id: user.id, product_id: product.id },
          { onConflict: "user_id,product_id", ignoreDuplicates: true });
      if (result.error) throw result.error;
    },
    onSuccess: async (_, product) => {
      notifyWishlistChanged();
      setSelected((current) => current?.id === product.id ? { ...current, saved: !product.saved } : current);
      await client.invalidateQueries({ queryKey: prefix });
    },
  });
  const data = explore.data;
  const spotlight = data?.spotlight;
  function openProduct(product: Product) {
    discovery.reset();
    save.reset();
    setOpeningError(false);
    setSelected(product);
  }
  const quests = [
    { name: "First Find", hint: "Collect your first product", count: data?.discovery_count ?? 0, target: 1, icon: Compass },
    { name: "Collector", hint: "Collect five different products", count: data?.discovery_count ?? 0, target: 5, icon: Trophy },
    { name: "Range Finder", hint: "Explore three categories", count: data?.category_count ?? 0, target: 3, icon: Layers },
  ];

  return <main className="mx-auto max-w-6xl space-y-7 px-4 py-8">
    <header className="relative overflow-hidden rounded-[1.75rem] bg-[#10110e] text-[#f7f1e6]">
      <div className={spotlight ? "grid md:grid-cols-[1fr_0.9fr]" : "grid"}>
        <div className="relative z-10 flex min-h-[280px] flex-col justify-center gap-5 px-6 py-9 sm:px-10 md:min-h-[400px]">
          <h1 className="font-serif text-5xl leading-[0.92] tracking-tight sm:text-6xl lg:text-7xl">Explore<br />XIXLV</h1>
          <p className="max-w-sm text-sm leading-relaxed text-[#d2c6b1] sm:text-base">Find pieces you want to wear, save them to your 1145 wishlist, and build your collection as you explore.</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="rounded-full bg-[#e4bf79] px-5 text-[#17140e] hover:bg-[#efd093]"><a href="#xixlv-catalogue">Browse the catalogue</a></Button>
            <Button asChild variant="ghost" className="rounded-full text-[#f7f1e6] hover:bg-white/10 hover:text-white"><Link to="/xixlv/workspace">Staff workspace</Link></Button>
          </div>
        </div>
        {spotlight && <button type="button" onClick={() => openProduct(spotlight)}
          className="group relative block min-h-64 overflow-hidden text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-[#e4bf79] md:min-h-full">
          <img src={spotlight.image_url ?? ""} alt="" className="absolute inset-0 h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-5 sm:p-7">
            <div className="min-w-0">
              <p className="text-sm text-[#e4bf79]">Catalogue spotlight</p>
              <p className="break-words text-xl font-semibold">{spotlight.name}</p>
            </div>
            <ArrowRight aria-hidden="true" className="mb-1 h-5 w-5 shrink-0" />
          </div>
        </button>}
      </div>
    </header>
    {data && <section aria-labelledby="xixlv-challenges" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="xixlv-challenges" className="text-xl font-semibold">Challenges</h2>
        <p className="font-semibold text-primary" aria-live="polite">{data.xp} XP</p>
      </div>
      <Card className="border-primary/30"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 font-semibold"><CalendarDays aria-hidden="true" className="h-4 w-4 text-primary" />Daily discovery</h3>
          <p className="text-sm" aria-live="polite">{data.daily_complete ? "Completed for today."
            : data.has_undiscovered ? "Collect one new product today." : "You have collected every product in the current catalogue."}</p>
          <p className="text-xs text-muted-foreground">Resets {localDate(data.daily_reset_at)} (Johannesburg time)</p>
        </div>
        {!data.daily_complete && data.has_undiscovered && <Button asChild variant="outline">
          <a href="#xixlv-catalogue" onClick={() => { setFilter("remaining"); setSearch(""); setPage(0); }}>Find a product</a>
        </Button>}
      </CardContent></Card>
      <ul className="grid gap-3 sm:grid-cols-3">
        {quests.map(({ name, hint, count, target, icon: Icon }) => <li key={name}>
          <Card className="h-full"><CardContent className="space-y-2 p-4">
            <p className="flex items-center gap-2 font-semibold">
              {count >= target ? <Check aria-hidden="true" className="h-4 w-4 text-emerald-600" /> : <Icon aria-hidden="true" className="h-4 w-4 text-primary" />}
              {name}
            </p>
            <p className="text-sm text-muted-foreground">{hint}</p>
            <Progress value={Math.min(count / target, 1) * 100} aria-label={name} />
            <p className="text-sm">{count >= target ? "Completed" : `${count} / ${target}`}</p>
          </CardContent></Card>
        </li>)}
      </ul>
      <p className="text-xs text-muted-foreground">XP tracks discoveries and has no cash or UCoin value.</p>
    </section>}
    <section aria-labelledby="xixlv-catalogue" className="space-y-4 border-t pt-6">
      <h2 id="xixlv-catalogue" className="text-xl font-semibold">Catalogue</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Catalogue filter">
        {filters.map((option) => <Button key={option.id} variant={filter === option.id ? "default" : "outline"}
          aria-pressed={filter === option.id} onClick={() => { setFilter(option.id); setPage(0); }}>
          {option.label}
        </Button>)}
      </div>
      <label className="block max-w-md text-sm">Search products or categories
        <Input className="mt-1" value={search} maxLength={100} onChange={(event) => {
          setSearch(event.target.value);
          setPage(0);
        }} />
      </label>
      {explore.isPending ? <p role="status">Loading catalogue...</p>
        : explore.isError ? <div role="alert" className="space-y-2">
          <p>Could not load the XIXLV catalogue.</p><Button variant="outline" onClick={() => void explore.refetch()}>Retry</Button>
        </div> : data?.products.length === 0 ? <p className="text-sm text-muted-foreground">{filters.find((option) => option.id === filter)?.empty}</p>
        : <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {data?.products.map((product) => <li key={product.id}>
            <button type="button" className="group h-full w-full overflow-hidden rounded-2xl border bg-card text-left hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              onClick={() => openProduct(product)}>
              <div className="relative aspect-[4/5] overflow-hidden bg-muted">
                {product.image_url ? <img src={product.image_url} alt="" className="h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105" loading="lazy" />
                  : <div className="flex h-full items-center justify-center"><Package className="h-8 w-8 text-muted-foreground" aria-hidden="true" /></div>}
                {product.saved && <span className="absolute right-2 top-2 rounded-full bg-background p-2">
                  <Heart aria-hidden="true" className="h-4 w-4 fill-current text-primary" /><span className="sr-only">Saved</span>
                </span>}
              </div>
              <div className="space-y-1 p-3">
                <p className="font-medium">{product.name}</p>
                {product.category && <p className="text-xs text-muted-foreground">{product.category}</p>}
                <p className="text-xs font-medium text-primary">{product.discovered ? "Collected" : "Discover"}</p>
              </div>
            </button>
          </li>)}
        </ul>}
      {(page > 0 || data?.has_more) && <nav className="flex gap-2" aria-label="Catalogue pages">
        <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}><ArrowLeft className="mr-1 h-4 w-4" />Previous</Button>
        <Button variant="outline" disabled={!data?.has_more} onClick={() => setPage(page + 1)}>Next<ArrowRight className="ml-1 h-4 w-4" /></Button>
      </nav>}
    </section>
    <Dialog open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
      {selected && <DialogContent className="max-h-[85dvh] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{selected.name}</DialogTitle>
          <DialogDescription>{selected.category ?? "XIXLV catalogue"}</DialogDescription>
        </DialogHeader>
        {selected.image_url && <img src={selected.image_url} alt="" className="max-h-64 w-full rounded-lg bg-muted object-contain" />}
        {selected.description && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{selected.description}</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={selected.discovered || discovery.isPending} onClick={() => discovery.mutate(selected)}>
            {selected.discovered ? "Collected" : discovery.isPending ? "Collecting..." : "Collect discovery (+10 XP)"}
          </Button>
          <Button variant="outline" aria-pressed={!!selected.saved} disabled={save.isPending} onClick={() => save.mutate(selected)}>
            <Heart aria-hidden="true" className={selected.saved ? "mr-1.5 h-4 w-4 fill-current" : "mr-1.5 h-4 w-4"} />
            {selected.saved ? "Remove from wishlist" : "Save to wishlist"}
          </Button>
          {isNative() ? <Button variant="outline" onClick={() => {
            void openExternal(getAppUrl(`/product/${encodeURIComponent(selected.slug)}`)).catch(() => setOpeningError(true));
          }}>View in store</Button> : <Button asChild variant="outline">
            <Link to={`/product/${encodeURIComponent(selected.slug)}`}>View in store</Link>
          </Button>}
        </div>
        {discovery.isError && <p role="alert" className="text-sm text-destructive">{discovery.error.message}</p>}
        {save.isError && <p role="alert" className="text-sm text-destructive">Could not update your wishlist. Try again.</p>}
        {openingError && <p role="alert" className="text-sm text-destructive">Could not open the store.</p>}
      </DialogContent>}
    </Dialog>
  </main>;
}
