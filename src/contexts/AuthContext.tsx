import React, { createContext, useState, useContext, useEffect, useRef } from "react";
import { User, Profile, type AppRole } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Session } from "@supabase/supabase-js";
import { useLoadingManager } from "@/hooks/useLoadingManager";
import { getAppUrl } from "@/lib/appUrl";
import { additionalDashboard, type TeamWorkspace } from "@/lib/workspaceRoles";

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ redirectPath?: string }>;
  register: (email: string, password: string, name: string, role?: 'consumer' | 'merchant' | 'driver' | 'influencer' | 'restaurateur') => Promise<{ redirectPath?: string }>;
  logout: () => Promise<void>;
  roles: readonly AppRole[];
  teamWorkspaces: readonly TeamWorkspace[];
  isMerchant: boolean;
  isAdmin: boolean;
  isDriver: boolean;
  isInfluencer: boolean;
  /** Signed up (or has since registered) to run an eatery in the Food Court. */
  isRestaurateur: boolean;
  refreshUserProfile: () => Promise<void>;
  verifyEmailOtp: (email: string, token: string) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [teamWorkspaces, setTeamWorkspaces] = useState<TeamWorkspace[]>([]);
  const [isMerchant, setIsMerchant] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isDriver, setIsDriver] = useState(false);
  const [isInfluencer, setIsInfluencer] = useState(false);
  const [isRestaurateur, setIsRestaurateur] = useState(false);
  const { toast } = useToast();
  // Starts as "loading" so a page refresh never renders a signed-out frame
  // (which made ProtectedRoute bounce users to the login page).
  const loadingManager = useLoadingManager('auth');
  // Id of the user whose profile is currently loaded; lets us skip refetching
  // on the SIGNED_IN / TOKEN_REFRESHED events Supabase re-emits on tab focus.
  const loadedUserIdRef = useRef<string | null>(null);

  const getRedirectPathForRole = async (userRole: string, isMerchantApproved: boolean, isDriverUser: boolean, isInfluencerUser: boolean, userId: string, isLogin: boolean = true): Promise<string> => {
    if (userRole === 'admin') return '/admin/dashboard';
    if (isInfluencerUser) return '/influencer/dashboard';
    if (isDriverUser) return '/driver/dashboard';
    if (userRole === 'merchant' || isMerchantApproved) {
      if (!isLogin) return '/login';
      // Check onboarding status
      const { data: merchant } = await supabase
        .from('merchants')
        .select('onboarding_status')
        .eq('user_id', userId)
        .maybeSingle();
      if (merchant && merchant.onboarding_status !== 'ACTIVE') {
        return '/merchant/onboarding';
      }
      return '/merchant/dashboard';
    }
    return '/dashboard';
  };

  const clearAuthState = () => {
    loadedUserIdRef.current = null;
    setUser(null);
    setRoles([]);
    setTeamWorkspaces([]);
    setSession(null);
    setIsMerchant(false);
    setIsAdmin(false);
    setIsDriver(false);
    setIsInfluencer(false);
    setIsRestaurateur(false);
  };

  const checkDriverStatus = async (userId: string): Promise<boolean> => {
    try {
      const { data: driver } = await supabase
        .from('drivers')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();
      return !!driver;
    } catch (error) {
      return false;
    }
  };

  const checkMerchantStatus = async (userId: string): Promise<boolean> => {
    try {
      const { data: merchant } = await supabase
        .from('merchants')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();
      return !!merchant;
    } catch (error) {
      console.error('Error checking merchant status:', error);
      return false;
    }
  };


  const loadUserProfile = async (session: Session | null, operation: string = 'auth') => {
    if (!session?.user) {
      clearAuthState();
      loadingManager.stopLoading(operation);
      return;
    }

    // Keep the signup route available while the restaurateur profile is being created.
    const joinedAsRestaurateur = session.user.user_metadata?.joining_as === 'restaurateur';


    try {
      const [profileResult, rolesResult, workspaceResult] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', session.user.id),
        supabase.rpc("my_app_workspaces"),
      ]);
      
      if (profileResult.error) {
        console.error('Error fetching profile:', profileResult.error);
        clearAuthState();
        loadingManager.stopLoading(operation);
        return;
      }
      
      const profile = profileResult.data;
      const roles = rolesResult.data || [];
      const userRoles = roles.map(r => r.role);
      setRoles(userRoles);
      setTeamWorkspaces((workspaceResult.data ?? []) as TeamWorkspace[]);
      
      if (profile) {
        const [merchantStatus, driverStatus] = await Promise.all([
          checkMerchantStatus(profile.id),
          checkDriverStatus(profile.id)
        ]);
        
        let primaryRole: AppRole = userRoles.includes(profile.role) ? profile.role : 'consumer';
        if (userRoles.includes('admin')) {
          primaryRole = 'admin';
        } else if (driverStatus || userRoles.includes('driver')) {
          primaryRole = 'driver';
        } else if (merchantStatus || userRoles.includes('merchant')) {
          primaryRole = 'merchant';
        }
        
        const userData: User = {
          id: profile.id,
          email: profile.email,
          name: profile.name,
          avatar_url: profile.avatar_url,
          phone: profile.phone,
          role: primaryRole,
          emailVerified: !!session.user.email_confirmed_at,
        };
        setUser(userData);
        loadedUserIdRef.current = profile.id;
        
        setIsAdmin(userRoles.includes('admin'));
        setIsInfluencer(userRoles.includes('influencer'));
        setIsRestaurateur(joinedAsRestaurateur || userRoles.includes('restaurateur'));
        setIsMerchant(merchantStatus || userRoles.includes('merchant'));
        setIsDriver(driverStatus || userRoles.includes('driver'));
        
        console.log('User profile loaded:', { userId: profile.id, role: primaryRole });
      } else {
        const userData: User = {
          id: session.user.id,
          email: session.user.email || '',
          name: session.user.user_metadata?.name || '',
          avatar_url: session.user.user_metadata?.avatar_url || null,
          role: 'consumer',
          emailVerified: !!session.user.email_confirmed_at,
        };
        setUser(userData);
        loadedUserIdRef.current = session.user.id;
        setIsAdmin(false);
        setIsMerchant(false);
        setIsDriver(false);
        setIsInfluencer(false);
        setIsRestaurateur(joinedAsRestaurateur);
      }
    } catch (error) {
      console.error('Error loading user profile:', error);
      clearAuthState();
    } finally {
      loadingManager.stopLoading(operation);
    }
  };

  const refreshUserProfile = async () => {
    // Read the live session: right after signInWithPassword the `session`
    // state has not caught up yet, and callers navigate on our return.
    const { data: { session: current } } = await supabase.auth.getSession();
    const activeSession = current ?? session;
    if (activeSession?.user) {
      setSession(activeSession);
      loadingManager.startLoading('refresh');
      await loadUserProfile(activeSession, 'refresh');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };

  useEffect(() => {
    let mounted = true;
    let initialSessionHandled = false;
    loadingManager.startLoading('auth');

    // Safety timeout to prevent infinite loading
    const safetyTimeout = setTimeout(() => {
      if (mounted && loadingManager.isBusy()) {
        console.warn('Auth loading safety timeout reached, forcing loading complete');
        loadingManager.stopLoading();
      }
    }, 6000);

    const getInitialSession = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        console.log('Initial session check:', session ? 'Session found' : 'No session');
        
        if (error) {
          console.error('Error getting session:', error);
          // Clear stale tokens on refresh token errors
          if (error.message?.includes('Refresh Token') || error.message?.includes('refresh_token')) {
            console.warn('Stale refresh token detected, signing out...');
            await supabase.auth.signOut();
          }
          if (mounted) {
            clearAuthState();
            loadingManager.stopLoading('auth');
          }
          return;
        }

        if (mounted && !initialSessionHandled) {
          initialSessionHandled = true;
          setSession(session);
          if (session) {
            await loadUserProfile(session);
          } else {
            loadingManager.stopLoading('auth');
          }
        }
      } catch (error: any) {
        console.error('Error in getInitialSession:', error);
        // Handle refresh token errors thrown as exceptions
        if (error?.message?.includes('Refresh Token') || error?.message?.includes('refresh_token')) {
          console.warn('Stale refresh token detected, signing out...');
          try { await supabase.auth.signOut(); } catch (_) {}
        }
        if (mounted) {
          clearAuthState();
          loadingManager.stopLoading('auth');
        }
      }
    };

    getInitialSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        console.log('Auth state changed:', event, session ? 'Session exists' : 'No session');
        
        if (mounted) {
          setSession(session);
          
          if (event === 'SIGNED_OUT') {
            clearAuthState();
            loadingManager.stopLoading();
          } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
            if (session?.user?.id && session.user.id === loadedUserIdRef.current) return;
            setTimeout(async () => {
              if (mounted && session) {
                await loadUserProfile(session);
              }
            }, 0);
          } else if (event === 'INITIAL_SESSION') {
            if (initialSessionHandled) return;
            initialSessionHandled = true;
            if (session) {
              setTimeout(async () => {
                if (mounted) {
                  await loadUserProfile(session);
                }
              }, 0);
            } else {
              loadingManager.stopLoading('auth');
            }
          }
        }
      }
    );

    return () => {
      mounted = false;
      clearTimeout(safetyTimeout);
      subscription.unsubscribe();
    };
  }, []);

  const login = async (email: string, password: string): Promise<{ redirectPath?: string }> => {
    loadingManager.startLoading('login');
    
    try {
      let { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });
      // A password pasted from an email often brings a trailing space, tab or line
      // break with it. Only after a failed attempt, try once without them.
      if (error && password !== password.trim() && password.trim().length > 0) {
        ({ data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: password.trim() }));
      }

      if (error) {
        loadingManager.stopLoading('login');
        toast({
          variant: "destructive",
          title: "Login Failed",
          description: error.message,
        });
        throw error;
      }
      
      if (data.user) {
        // Load the profile and role flags into context before returning: callers
        // navigate on our result straight away, and the SIGNED_IN listener loads
        // them on its own schedule. Navigating first made the route guards see
        // "no user" and send people back to a login page.
        if (data.session) {
          setSession(data.session);
          loadingManager.startLoading('login-profile');
        }
        const [rolesResult, merchantResult, driverResult] = await Promise.all([
          supabase.from('user_roles').select('role').eq('user_id', data.user.id),
          checkMerchantStatus(data.user.id),
          checkDriverStatus(data.user.id),
          data.session ? loadUserProfile(data.session, 'login-profile') : Promise.resolve(),
        ]);
        
        const userRoles = rolesResult.data?.map(r => r.role) || [];
        const isInfluencerUser = userRoles.includes('influencer');
        const isDriverUser = driverResult || userRoles.includes('driver');
        const isMerchantUser = merchantResult || userRoles.includes('merchant');
        const userRole = userRoles.includes('admin') ? 'admin' :
                        isMerchantUser ? 'merchant' : 'consumer';
        let redirectPath = await getRedirectPathForRole(userRole, isMerchantUser, isDriverUser, isInfluencerUser, data.user.id, true);
        // Someone who signed up to run an eatery lands on its dashboard (unless a role dashboard takes priority).
        if (userRole === 'consumer' && !isDriverUser && !isInfluencerUser && (userRoles.includes('restaurateur') || data.user.user_metadata?.joining_as === 'restaurateur')) {
          redirectPath = '/eatery/dashboard';
        }
        // Store staff (added to someone else's store) go to that store's order console.
        if (userRole === 'consumer' && redirectPath !== '/eatery/dashboard' && !isDriverUser && !isInfluencerUser) {
          const { data: storeAccess } = await (supabase as unknown as { rpc: (fn: string) => PromiseLike<{ data: unknown }> })
            .rpc('merchant_my_access');
          if (Array.isArray(storeAccess) && storeAccess.length > 0) redirectPath = '/merchant/console';
          else redirectPath = additionalDashboard(userRoles) ?? redirectPath;
        }

        toast({
          title: "Login Successful",
          description: "Welcome back!",
        });
        
        loadingManager.stopLoading('login');
        return { redirectPath };
      }
      
      loadingManager.stopLoading('login');
      return {};
    } catch (error) {
      loadingManager.stopLoading('login');
      if (error instanceof Error && !error.message.includes("Login Failed")) {
        toast({
          variant: "destructive",
          title: "Login Failed",
          description: error.message,
        });
      }
      throw error;
    }
  };

  const register = async (email: string, password: string, name: string, role: 'consumer' | 'merchant' | 'driver' | 'influencer' | 'restaurateur' = 'consumer'): Promise<{ redirectPath?: string }> => {
    loadingManager.startLoading('register');
    
    try {
      console.log('Starting registration process...');
      
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: getAppUrl("/"),
          data: {
            name: name,
            // A restaurateur signs up as a consumer with `joining_as`; the database grants
            // the restaurateur role from that.
            role: role === 'restaurateur' ? 'consumer' : role,
            ...(role === 'restaurateur' ? { joining_as: 'restaurateur' } : {})
          }
        }
      });
      
      console.log('Registration response:', { data, error });
      
      if (error) {
        console.error('Registration error:', error);
        loadingManager.stopLoading('register');
        
        let errorMessage = error.message;
        if (error.message.includes('already registered') || error.message.includes('already been registered')) {
          errorMessage = "This email is already registered. Please try logging in instead.";
        } else if (error.message.includes('User already registered')) {
          errorMessage = "An account with this email already exists. Please sign in instead.";
        } else if (error.message.includes('Unexpected status code returned from hook') || error.status === 500) {
          errorMessage = "Registration is temporarily unavailable because the email confirmation step failed. Please try again in a moment.";
        }
        
        toast({
          variant: "destructive",
          title: "Registration Failed",
          description: errorMessage,
        });
        throw error;
      }
      
      if (data.user) {
        // Sign out any auto-created session so the user must log in fresh
        try { await supabase.auth.signOut(); } catch (_) {}
        clearAuthState();

        const verifyPath = `/verify-email?email=${encodeURIComponent(email)}`;
        if (!data.user.email_confirmed_at) {
          loadingManager.stopLoading('register');
          toast({
            title: "Check your email",
            description: "We sent a 6-digit confirmation code to your inbox.",
          });
          return { redirectPath: verifyPath };
        } else {
          toast({
            title: "Registration Successful",
            description: "Account created. Please log in to continue.",
          });
          loadingManager.stopLoading('register');
          return { redirectPath: '/login' };
        }
      } else {
        loadingManager.stopLoading('register');
        return {};
      }
    } catch (error) {
      loadingManager.stopLoading('register');
      console.error('Registration failed:', error);
      if (error instanceof Error && !error.message.includes("Registration Failed")) {
        toast({
          variant: "destructive",
          title: "Registration Failed",
          description: error.message,
        });
      }
      throw error;
    }
  };

  const verifyEmailOtp = async (email: string, token: string) => {
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
    if (error) {
      toast({ variant: 'destructive', title: 'Verification failed', description: error.message });
      throw error;
    }
    toast({ title: 'Email verified', description: 'Your account is now active.' });
  };

  const resendVerification = async (email: string) => {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: getAppUrl('/') },
    });
    if (error) {
      toast({ variant: 'destructive', title: 'Could not resend', description: error.message });
      throw error;
    }
    toast({ title: 'Code sent', description: 'Check your inbox for a new confirmation code.' });
  };

  const logout = async () => {
    try {
      loadingManager.startLoading('logout');
      clearAuthState();
      
      const { error } = await supabase.auth.signOut();
      
      if (error) {
        console.error('Logout error:', error);
        toast({
          variant: "destructive",
          title: "Logout Failed",
          description: error.message,
        });
      } else {
        toast({
          title: "Logged Out",
          description: "You have been successfully logged out.",
        });
      }
    } catch (error) {
      console.error('Logout error:', error);
      toast({
        variant: "destructive",
        title: "Logout Failed",
        description: "An error occurred while logging out.",
      });
    } finally {
      loadingManager.stopLoading('logout');
    }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading: loadingManager.isLoading, login, register, logout, roles, teamWorkspaces, isMerchant, isAdmin, isDriver, isInfluencer, isRestaurateur, refreshUserProfile, verifyEmailOtp, resendVerification }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export const AuthConsumer = AuthContext.Consumer;
