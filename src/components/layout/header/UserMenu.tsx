import React from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { User, Store, Shield, ChevronDown, Truck, Car } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { User as UserType } from "@/types";

interface UserMenuProps {
  user: UserType | null;
  isAdmin: boolean;
  isMerchant: boolean;
  isDriver: boolean;
  isInfluencer: boolean;
  logout: () => Promise<void>;
}

const UserMenu: React.FC<UserMenuProps> = ({ user, isAdmin, isMerchant, isDriver, isInfluencer, logout }) => {
  const { roles, teamWorkspaces, isRestaurateur } = useAuth();
  if (!user) {
    return (
      <Link to="/login">
        <Button variant="outline">Sign in</Button>
      </Link>
    );
  }

  const getInitials = (name: string | undefined, email: string) => {
    if (name) {
      return name.split(' ').map(n => n[0]).join('').toUpperCase();
    }
    return email[0].toUpperCase();
  };

  /** Format name as initials + surname, e.g. "Thembinkosi Sabelo Mkhatshwa" → "T.S. Mkhatshwa" */
  const formatDisplayName = (name: string | undefined, email: string) => {
    if (!name || !name.trim()) return email;
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0];
    const surname = parts[parts.length - 1];
    const initials = parts.slice(0, -1).map(p => p[0].toUpperCase() + '.').join('');
    return `${initials} ${surname}`;
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="flex items-center space-x-2">
          <Avatar className="h-8 w-8">
            <AvatarImage src={user.avatar_url} />
            <AvatarFallback className="text-sm">
              {getInitials(user.name, user.email)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden md:flex items-center">
            {formatDisplayName(user.name, user.email)}
            {isAdmin && <Shield className="h-4 w-4 ml-2 text-destructive" />}
            <ChevronDown className="h-4 w-4 ml-1" />
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end">
        <DropdownMenuItem asChild>
          <Link to="/account" className="flex items-center">
            <User className="h-4 w-4 mr-2" />
            Account Settings
          </Link>
        </DropdownMenuItem>
        
        {!isMerchant && !isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/merchant/register" className="flex items-center">
              <Store className="h-4 w-4 mr-2" />
              Become a Merchant
            </Link>
          </DropdownMenuItem>
        )}
        
        {!isDriver && !isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/driver/register" className="flex items-center">
              <Truck className="h-4 w-4 mr-2" />
              Become a Driver
            </Link>
          </DropdownMenuItem>
        )}

        {!isInfluencer && !isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/influencer/register" className="flex items-center">
              <Truck className="h-4 w-4 mr-2" />
              Become an Influencer
            </Link>
          </DropdownMenuItem>
        )}
        
        {isMerchant && (
          <DropdownMenuItem asChild>
            <Link to="/merchant/dashboard" className="flex items-center">
              <Store className="h-4 w-4 mr-2" />
              Merchant Dashboard
            </Link>
          </DropdownMenuItem>
        )}
        
        {isDriver && (
          <DropdownMenuItem asChild>
            <Link to="/driver/dashboard" className="flex items-center">
              <Truck className="h-4 w-4 mr-2" />
              Driver Dashboard
            </Link>
          </DropdownMenuItem>
        )}

        <DropdownMenuItem asChild>
          <Link to="/fleet/dashboard" className="flex items-center">
            <Car className="h-4 w-4 mr-2" />
            Fleet Dashboard
          </Link>
        </DropdownMenuItem>

        {isInfluencer && (
          <DropdownMenuItem asChild>
            <Link to="/influencer/dashboard" className="flex items-center">
              <Truck className="h-4 w-4 mr-2" />
              Influencer Dashboard
            </Link>
          </DropdownMenuItem>
        )}
        
        {roles.includes("lease_owner") && <DropdownMenuItem asChild><Link to="/lease/my-assets">Lease owner dashboard</Link></DropdownMenuItem>}
        {roles.includes("lessee") && <DropdownMenuItem asChild><Link to="/lease/dashboard">My lease agreements</Link></DropdownMenuItem>}
        {roles.includes("service_provider") && <DropdownMenuItem asChild><Link to="/hire/provider">Service provider dashboard</Link></DropdownMenuItem>}
        {isRestaurateur && <DropdownMenuItem asChild><Link to="/eatery/dashboard">Eatery dashboard</Link></DropdownMenuItem>}
        {teamWorkspaces.includes("pos") && <DropdownMenuItem asChild><Link to="/merchant/console">1145 POS</Link></DropdownMenuItem>}
        {teamWorkspaces.includes("xixlv_staff") && <DropdownMenuItem asChild><Link to="/xixlv/workspace">XIXLV Workspace</Link></DropdownMenuItem>}
        {isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/admin/dashboard" className="flex items-center">
              <Shield className="h-4 w-4 mr-2" />
              Admin Dashboard
            </Link>
          </DropdownMenuItem>
        )}
        
        <DropdownMenuSeparator />
        
        <DropdownMenuItem 
          onClick={() => logout()}
          className="text-destructive focus:text-destructive"
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default UserMenu;
