import { Suspense, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/ThemeProvider";
import ErrorBoundary from "@/components/ErrorBoundary";
import PasswordChangeGate from "@/components/auth/PasswordChangeGate";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { getAppUrl } from "@/lib/appUrl";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { initNative, openExternal } from "@/lib/native";
import { refetchOnAppResume } from "@/lib/queryFocus";
import "@/index.css";

const Dashboard = lazyWithRetry(() => import("@/pages/LeaseDashboardPage"));
const Owners = lazyWithRetry(() => import("@/pages/AssetOwnerDashboard"));
const Marketplace = lazyWithRetry(() => import("@/pages/LeaseMarketplacePage"));
const Apply = lazyWithRetry(() => import("@/pages/LeaseApplyPage"));
const VerifyEmail = lazyWithRetry(() => import("@/pages/VerifyEmailPage"));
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
    <h1 className="text-center text-4xl font-bold tracking-tight">1145 Lease</h1>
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

function MobileApp() {
  const { user, isLoading, logout, roles } = useAuth();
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
  if (isLoading) return <p className="safe-top p-6" role="status">Loading 1145 Lease...</p>;
  if (!user) return <div className="safe-top safe-bottom"><SignIn /></div>;
  return <div className="safe-top safe-bottom min-h-screen">
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <nav className="flex flex-wrap gap-1" aria-label="Leasing">
          <Button variant="ghost" asChild><NavLink to="/lease/dashboard" className="aria-[current=page]:bg-accent">My leases</NavLink></Button>
          <Button variant="ghost" asChild><NavLink to="/lease/marketplace" className="aria-[current=page]:bg-accent">Browse</NavLink></Button>
          <Button variant="ghost" asChild><NavLink to="/lease/my-assets" className="aria-[current=page]:bg-accent">My assets</NavLink></Button>
        </nav>
        <Button variant="ghost" onClick={() => void signOut()} disabled={signingOut}>Sign out</Button>
        {signOutError && <p role="alert" className="text-sm text-destructive">Could not sign out. Try again.</p>}
      </div>
    </header>
    <Suspense fallback={<p role="status" className="p-6">Loading...</p>}>
      <Routes>
        <Route path="/lease/dashboard" element={<Dashboard />} />
        <Route path="/lease/marketplace" element={<Marketplace />} />
        <Route path="/lease/my-assets" element={<ProtectedRoute requireAuth requireVerified><Owners /></ProtectedRoute>} />
        <Route path="/lease/apply/:assetId" element={<ProtectedRoute requireAuth requireVerified><Apply successPath="/lease/dashboard?leaseTab=applications" /></ProtectedRoute>} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="*" element={<Navigate to={roles.includes("lease_owner") && !roles.includes("lessee") ? "/lease/my-assets" : "/lease/dashboard"} replace />} />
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
