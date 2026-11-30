import { Suspense, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import { Bell, BriefcaseBusiness } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRealtimeNotifications } from "@/hooks/useRealtimeNotifications";
import { notificationLink } from "@/lib/notificationLink";
import ErrorBoundary from "@/components/ErrorBoundary";
import PasswordChangeGate from "@/components/auth/PasswordChangeGate";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { getAppUrl } from "@/lib/appUrl";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { initNative, openExternal } from "@/lib/native";
import { refetchOnAppResume } from "@/lib/queryFocus";
import "@/index.css";

const Dashboard = lazyWithRetry(() => import("@/pages/hire/ProviderDashboardPage"));
const Order = lazyWithRetry(() => import("@/pages/hire/ServiceOrderPage"));
const client = new QueryClient();
refetchOnAppResume();

function SignIn() {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      await login(String(values.get("email")).trim(), String(values.get("password")));
    } catch {
      setError("Could not sign in. Check your details and try again.");
    } finally {
      setBusy(false);
    }
  }
  async function accountLink(path: string) {
    try {
      await openExternal(getAppUrl(path));
    } catch {
      setError("Could not open the 1145 website.");
    }
  }
  return <main className="mx-auto flex min-h-[80dvh] max-w-sm flex-col justify-center gap-5 px-4 py-8">
    <h1 className="text-center text-4xl font-bold tracking-tight">1145 Provider</h1>
    <Card>
      <CardHeader><CardTitle>Sign in with your 1145 account</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={submit} className="grid gap-3">
          <label className="text-sm">Email<Input className="mt-1" type="email" name="email" autoComplete="username" required /></label>
          <label className="text-sm">Password<Input className="mt-1" type="password" name="password" autoComplete="current-password" required /></label>
          <Button disabled={busy}>{busy ? "Signing in..." : "Sign in"}</Button>
        </form>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="link" className="px-0" onClick={() => void accountLink("/forgot-password")}>Reset password</Button>
          <Button variant="link" className="px-0" onClick={() => void accountLink("/register")}>Create 1145 account</Button>
        </div>
      </CardContent>
    </Card>
  </main>;
}

function ProviderAlerts() {
  const [open, setOpen] = useState(false);
  const { notifications, markAsRead, loading } = useRealtimeNotifications({ enableToast: false });
  const alerts = notifications.filter((item) => item.type === "service" && (
    /^\/hire\/provider(?:\?|$)/.test(notificationLink(item)) ||
    /^\/hire\/orders\/[^/?]+(?:\?|$)/.test(notificationLink(item))
  ));
  const unread = alerts.filter((item) => !item.read).length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`Provider alerts, ${unread} unread`}>
          <Bell aria-hidden />
          {unread > 0 && <span className="absolute ml-6 mb-6 rounded-full bg-primary px-1 text-[10px] text-primary-foreground">{Math.min(unread, 99)}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[60dvh] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <h2 className="font-semibold">Provider alerts</h2>
        {alerts.length ? <ul className="mt-2 divide-y divide-border">
          {alerts.map((item) => <li key={item.id}>
            <Link to={notificationLink(item)} onClick={() => { if (!item.read) void markAsRead(item.id); setOpen(false); }}
              className="block py-2 text-sm">
              <span className={item.read ? "font-medium" : "font-bold"}>{item.title}</span>
              <span className="block text-text-secondary">{item.message}</span>
            </Link>
          </li>)}
        </ul> : <p className="mt-2 text-sm text-text-secondary">{loading ? "Loading alerts…" : "No provider alerts yet."}</p>}
      </PopoverContent>
    </Popover>
  );
}

function ListingPreview() {
  const { slug = "" } = useParams();
  const [error, setError] = useState(false);
  return <main className="page-container py-8">
    <h1 className="type-title">Public listing</h1>
    <p className="mt-2 text-sm text-text-secondary">See how this service appears to clients on 1145.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Button variant="cta" onClick={() => void openExternal(getAppUrl(`/hire/${encodeURIComponent(slug)}`)).catch(() => setError(true))}>Open listing</Button>
      <Button variant="outline" asChild><Link to="/hire/provider?tab=listings">Back to listings</Link></Button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">The public listing could not be opened.</p>}
  </main>;
}

function MobileApp() {
  const { user, isLoading, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  async function signOut() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      await logout();
      client.clear();
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  }
  if (isLoading) return <p className="safe-top p-6" role="status">Loading 1145 Provider...</p>;
  if (!user) return <div className="safe-top safe-bottom"><SignIn /></div>;
  return <div className="safe-top safe-bottom min-h-screen">
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <Link to="/hire/provider" className="inline-flex items-center gap-2 font-semibold"><BriefcaseBusiness className="size-5" aria-hidden />1145 Provider</Link>
        <div className="flex items-center gap-1"><ProviderAlerts key={user.id} />
        <Button variant="ghost" onClick={() => void signOut()} disabled={signingOut}>Sign out</Button></div>
        {signOutError && <p role="alert" className="text-sm text-destructive">Could not sign out. Try again.</p>}
      </div>
    </header>
    <Suspense fallback={<p role="status" className="p-6">Loading...</p>}>
      <Routes>
        <Route path="/hire/provider" element={<Dashboard />} />
        <Route path="/hire/orders/:orderId" element={<Order />} />
        <Route path="/hire/:slug" element={<ListingPreview />} />
        <Route path="*" element={<Navigate to="/hire/provider" replace />} />
      </Routes>
    </Suspense>
    <PasswordChangeGate />
  </div>;
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <HelmetProvider>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <BrowserRouter><MobileApp /></BrowserRouter>
            <Toaster />
            <Sonner />
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </HelmetProvider>
  </ErrorBoundary>,
);
void initNative();
