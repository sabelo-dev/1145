import { Link } from "react-router-dom";
import React, { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import {
  SidebarProvider,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import AdminOverview from "@/components/admin/AdminOverview";
import AdminUsers from "@/components/admin/AdminUsers";
import AdminDeletionRequests from "@/components/admin/AdminDeletionRequests";
import AdminFounderPasses from "@/components/admin/AdminFounderPasses";
import AdminMerchants from "@/components/admin/AdminMerchants";
import AdminMerchantAI from "@/components/admin/AdminMerchantAI";
import AdminProducts from "@/components/admin/AdminProducts";
import AdminOrders from "@/components/admin/AdminOrders";
import AdminRefunds from "@/components/admin/AdminRefunds";
import AdminCategories from "@/components/admin/AdminCategories";
import AdminReviews from "@/components/admin/AdminReviews";
import AdminCMS from "@/components/admin/AdminCMS";
import AdminNotifications from "@/components/admin/AdminNotifications";
import AdminAnalytics from "@/components/admin/AdminAnalytics";
import AdminGrowth from "@/components/admin/AdminGrowth";
import AdminAuctionAnalytics from "@/components/admin/AdminAuctionAnalytics";
import AdminAuditLogs from "@/components/admin/AdminAuditLogs";
import AdminSettings from "@/components/admin/AdminSettings";
import { AdminShipping } from "@/components/admin/AdminShipping";
import AdminAuctions from "@/components/admin/AdminAuctions";
import AdminDrivers from "@/components/admin/AdminDrivers";
import AdminDriverCompliance from "@/components/admin/AdminDriverCompliance";
import AdminEateries from "@/components/admin/AdminEateries";
import AdminServiceMarketplace from "@/components/admin/AdminServiceMarketplace";
import AdminUCoin from "@/components/admin/AdminUCoin";
import { AdminSocialMining } from "@/components/admin/AdminSocialMining";
import AdminGoldPricing from "@/components/admin/AdminGoldPricing";
import AdminInbox from "@/components/admin/AdminInbox";
import AdminDisputes from "@/components/admin/AdminDisputes";
import AdminPromotions from "@/components/admin/AdminPromotions";
import AdminSocialMedia from "@/components/admin/AdminSocialMedia";
import AdminRideMonitoring from "@/components/admin/AdminRideMonitoring";
import AdminRideAnalytics from "@/components/admin/AdminRideAnalytics";
import AdminRidePricing from "@/components/admin/AdminRidePricing";
import AdminLeases from "@/components/admin/AdminLeases";
import AdminAssetLifecycle from "@/components/admin/AdminAssetLifecycle";
import AdminLeaseAnalytics from "@/components/admin/AdminLeaseAnalytics";
import AdminRiskMonitoring from "@/components/admin/AdminRiskMonitoring";
import SafetyComplianceDashboard from "@/components/admin/SafetyComplianceDashboard";
import EmergencyMonitor from "@/components/admin/EmergencyMonitor";
import { useUrlTab } from "@/hooks/useUrlTab";
import {
  LayoutDashboard,
  Users,
  Store,
  Package, 
  ShoppingCart,
  RotateCcw,
  MessageSquare,
  DollarSign,
  FileText,
  Megaphone,
  BarChart3,
  FileText as AuditIcon,
  Settings,
  Shield,
  LogOut,
  User,
  Truck,
  Gavel,
  TrendingUp,
  Coins,
  Pickaxe,
  Inbox,
  Crown,
  Car,
  AlertTriangle,
  UserX,
  Headphones,
  Percent,
  Sparkles,
} from "lucide-react";

const AdminDashboard = () => {
  const { user, logout } = useAuth();
  const [urlTab, setActiveTab] = useUrlTab("overview");
  // Old links and bookmarks still say ?tab=vendors.
  const activeTab = urlTab === "vendors" ? "merchants" : urlTab;

  // Tickets nobody has answered yet, shown on the sidebar.
  const [openTickets, setOpenTickets] = useState(0);
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("support_tickets")
      .select("id", { count: "exact", head: true })
      .eq("status", "open")
      .then(({ count }) => {
        if (!cancelled) setOpenTickets(count ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const sidebarItems = [
    { id: "overview", title: "Overview", icon: LayoutDashboard },
    { id: "inbox", title: "Email Inbox", icon: Inbox },
    { id: "support", title: "Support Tickets", icon: Headphones },
    { id: "users", title: "User Management", icon: Users },
    { id: "deletion-requests", title: "Deletion Requests", icon: UserX },
    { id: "founder-passes", title: "Founders Passes", icon: Crown },
    { id: "merchants", title: "Merchant Management", icon: Store },
    { id: "merchant-ai", title: "Merchant AI", icon: Sparkles },
    { id: "drivers", title: "Driver Management", icon: Truck },
    { id: "driver-compliance", title: "Driver Verification", icon: Shield },
    { id: "eateries", title: "Eateries (Food)", icon: Store },
    { id: "service-marketplace", title: "Service Marketplace", icon: Package },
    { id: "leases", title: "Lease Management", icon: FileText },
    { id: "influencers", title: "Influencer Management", icon: Crown },
    { id: "ucoin", title: "UCoin Management", icon: Coins },
    { id: "shipping", title: "Shipping Management", icon: Truck },
    { id: "orders", title: "Orders (All)", icon: ShoppingCart },
    { id: "refunds", title: "Refunds & Returns", icon: RotateCcw },
    { id: "products", title: "Products (All)", icon: Package },
    { id: "promotions", title: "Promotions & Discounts", icon: Percent },
    { id: "auctions", title: "Auctions", icon: Gavel },
    { id: "auction-analytics", title: "Auction Analytics", icon: TrendingUp },
    { id: "gold-pricing", title: "Gold Pricing", icon: Coins },
    { id: "social-mining", title: "Social Mining", icon: Pickaxe },
    { id: "categories", title: "Categories", icon: FileText },
    { id: "analytics", title: "Reports & Analytics", icon: BarChart3 },
    { id: "growth", title: "Growth Command Centre", icon: TrendingUp },
    { id: "settings", title: "System Settings", icon: Settings },
    { id: "reviews", title: "Reviews & Complaints", icon: MessageSquare },
    { id: "cms", title: "CMS / Pages", icon: FileText },
    { id: "notifications", title: "Notifications", icon: Megaphone },
    { id: "audit", title: "Logs / Audit Trail", icon: AuditIcon },
    { id: "rides", title: "Ride Monitoring", icon: Car },
    { id: "ride-analytics", title: "Ride Analytics", icon: TrendingUp },
    { id: "ride-pricing", title: "Ride Pricing", icon: DollarSign },
    { id: "leases", title: "Lease Management", icon: FileText },
    { id: "asset-lifecycle", title: "Asset Lifecycle", icon: Package },
    { id: "lease-analytics", title: "Lease Analytics", icon: TrendingUp },
    { id: "risk-monitoring", title: "Risk & Credit", icon: Shield },
    { id: "safety-compliance", title: "Safety & Compliance", icon: AlertTriangle },
    { id: "emergencies", title: "Emergency Monitor", icon: Shield },
  ];

  return (
    <ProtectedRoute requireAuth requireAdmin>
      <SidebarProvider>
        <AdminDashboardContent
          sidebarItems={sidebarItems}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          openTickets={openTickets}
          user={user}
          handleLogout={handleLogout}
        />
      </SidebarProvider>
    </ProtectedRoute>
  );
};

interface SidebarItem {
  id: string;
  title: string;
  icon: React.ForwardRefExoticComponent<any>;
}

interface AdminDashboardContentProps {
  sidebarItems: SidebarItem[];
  activeTab: string;
  setActiveTab: (id: string) => void;
  openTickets: number;
  user: any;
  handleLogout: () => void;
}

const AdminDashboardContent: React.FC<AdminDashboardContentProps> = ({
  sidebarItems,
  activeTab,
  setActiveTab,
  openTickets,
  user,
  handleLogout,
}) => {
  const { isMobile, setOpenMobile } = useSidebar();

  const handleItemClick = (id: string) => {
    setActiveTab(id);
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  return (
    <div className="min-h-screen flex w-full bg-background">
      <Sidebar className="border-r">
        <SidebarHeader className="p-4 border-b">
          <div className="flex items-center gap-2">
            <Shield className="h-6 w-6 text-primary" />
            <span className="font-semibold text-foreground">Admin Dashboard</span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild><Link to="/admin/xixlv">XIXLV workspace</Link></SidebarMenuButton>
            </SidebarMenuItem>
            {sidebarItems.map((item) => (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  onClick={() => handleItemClick(item.id)}
                  isActive={activeTab === item.id}
                  className="w-full justify-start"
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.title}</span>
                  {item.id === "support" && openTickets > 0 && (
                    <span className="ml-auto rounded-full bg-destructive px-2 text-xs font-medium text-destructive-foreground">
                      {openTickets}
                    </span>
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
      </Sidebar>
      
      <SidebarInset className="flex-1 min-w-0 overflow-x-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b px-4 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex items-center gap-2">
            <SidebarTrigger className="-ml-1" />
            <h1 className="text-lg font-semibold text-foreground">
              {sidebarItems.find(item => item.id === activeTab)?.title}
            </h1>
          </div>
          
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="relative h-8 w-8 rounded-full">
                <Avatar className="h-8 w-8">
                  <AvatarImage src={user?.avatar_url || ''} alt={user?.name || 'Admin'} />
                  <AvatarFallback>
                    {user?.name?.charAt(0)?.toUpperCase() || 'A'}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end" forceMount>
              <div className="flex flex-col space-y-1 p-2">
                <p className="text-sm font-medium leading-none">{user?.name || 'Admin'}</p>
                <p className="text-xs leading-none text-muted-foreground">{user?.email}</p>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleItemClick('settings')}>
                <User className="mr-2 h-4 w-4" />
                <span>Profile Settings</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleLogout}>
                <LogOut className="mr-2 h-4 w-4" />
                <span>Log out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        
        <main className="flex-1 min-w-0 overflow-x-hidden p-4 md:p-6 bg-background">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full h-full">
            <TabsList className="hidden">
              <SidebarMenuItem>
              <SidebarMenuButton asChild><Link to="/admin/xixlv">XIXLV workspace</Link></SidebarMenuButton>
            </SidebarMenuItem>
            {sidebarItems.map((item) => (
                <TabsTrigger key={item.id} value={item.id}>
                  {item.title}
                </TabsTrigger>
              ))}
            </TabsList>
            
            <TabsContent value="overview" className="mt-0">
              <AdminOverview />
            </TabsContent>
            <TabsContent value="promotions" className="mt-0">
              <AdminPromotions />
            </TabsContent>
            <TabsContent value="support" className="mt-0">
              <AdminDisputes />
            </TabsContent>
            <TabsContent value="inbox" className="mt-0">
              <AdminInbox />
            </TabsContent>
            <TabsContent value="users" className="mt-0">
              <AdminUsers />
            </TabsContent>
            <TabsContent value="eateries" className="mt-0">
              <AdminEateries />
            </TabsContent>
            <TabsContent value="service-marketplace" className="mt-0">
              <AdminServiceMarketplace />
            </TabsContent>
            <TabsContent value="deletion-requests" className="mt-0">
              <AdminDeletionRequests />
            </TabsContent>
            <TabsContent value="founder-passes" className="mt-0">
              <AdminFounderPasses />
            </TabsContent>
            <TabsContent value="merchants" className="mt-0">
              <AdminMerchants />
            </TabsContent>
            <TabsContent value="merchant-ai" className="mt-0">
              <AdminMerchantAI />
            </TabsContent>
            <TabsContent value="products" className="mt-0">
              <AdminProducts />
            </TabsContent>
            <TabsContent value="auctions" className="mt-0">
              <AdminAuctions />
            </TabsContent>
            <TabsContent value="auction-analytics" className="mt-0">
              <AdminAuctionAnalytics />
            </TabsContent>
            <TabsContent value="ucoin" className="mt-0">
              <AdminUCoin />
            </TabsContent>
            <TabsContent value="social-mining" className="mt-0">
              <AdminSocialMining />
            </TabsContent>
            <TabsContent value="influencers" className="mt-0">
              <AdminSocialMedia />
            </TabsContent>
            <TabsContent value="gold-pricing" className="mt-0">
              <AdminGoldPricing />
            </TabsContent>
            <TabsContent value="orders" className="mt-0">
              <AdminOrders />
            </TabsContent>
            <TabsContent value="refunds" className="mt-0">
              <AdminRefunds />
            </TabsContent>
            <TabsContent value="categories" className="mt-0">
              <AdminCategories />
            </TabsContent>
            <TabsContent value="analytics" className="mt-0">
              <AdminAnalytics />
            </TabsContent>
            <TabsContent value="growth" className="mt-0">
              <AdminGrowth />
            </TabsContent>
            <TabsContent value="settings" className="mt-0">
              <AdminSettings />
            </TabsContent>
            <TabsContent value="reviews" className="mt-0">
              <AdminReviews />
            </TabsContent>
            <TabsContent value="cms" className="mt-0">
              <AdminCMS />
            </TabsContent>
            <TabsContent value="notifications" className="mt-0">
              <AdminNotifications />
            </TabsContent>
            <TabsContent value="audit" className="mt-0">
              <AdminAuditLogs />
            </TabsContent>
            <TabsContent value="shipping" className="mt-0">
              <AdminShipping />
            </TabsContent>
            <TabsContent value="drivers" className="mt-0">
              <AdminDrivers />
            </TabsContent>
            <TabsContent value="driver-compliance" className="mt-0">
              <AdminDriverCompliance />
            </TabsContent>
            <TabsContent value="rides" className="mt-0">
              <AdminRideMonitoring />
            </TabsContent>
            <TabsContent value="ride-analytics" className="mt-0">
              <AdminRideAnalytics />
            </TabsContent>
            <TabsContent value="ride-pricing" className="mt-0">
              <AdminRidePricing />
            </TabsContent>
            <TabsContent value="leases" className="mt-0">
              <AdminLeases />
            </TabsContent>
            <TabsContent value="asset-lifecycle" className="mt-0">
              <AdminAssetLifecycle />
            </TabsContent>
            <TabsContent value="lease-analytics" className="mt-0">
              <AdminLeaseAnalytics />
            </TabsContent>
            <TabsContent value="risk-monitoring" className="mt-0">
              <AdminRiskMonitoring />
            </TabsContent>
            <TabsContent value="safety-compliance" className="mt-0">
              <SafetyComplianceDashboard />
            </TabsContent>
            <TabsContent value="emergencies" className="mt-0">
              <EmergencyMonitor />
            </TabsContent>
          </Tabs>
        </main>
      </SidebarInset>
    </div>
  );
};

export default AdminDashboard;