
export type AppRole = 'consumer' | 'merchant' | 'admin' | 'driver' | 'influencer' | 'restaurateur' | 'passenger' | 'fleet_manager' | 'service_provider' | 'lease_owner' | 'lessee';

export interface User {
  id: string;
  email: string;
  name?: string;
  avatar_url?: string;
  phone?: string;
  role: AppRole;
  emailVerified?: boolean;
}

export interface Profile {
  id: string;
  email: string;
  name?: string;
  avatar_url?: string;
  role: AppRole;
  created_at: string;
  updated_at: string;
}

export interface ProductVariation {
  id: string;
  productId: string;
  sku?: string;
  price: number;
  quantity: number;
  attributes: Record<string, string>; // e.g., { color: "Red", size: "M" }
  imageUrl?: string;
}

export type ListingType = 'sale' | 'lease' | 'both' | 'lease_to_own';

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  price: number;
  compareAtPrice?: number;
  images: string[];
  category: string;
  subcategory?: string;
  rating: number;
  reviewCount: number;
  inStock: boolean;
  merchantId: string;
  merchantName: string;
  merchantSlug?: string;
  /** Where the merchant fulfils orders (countries/regions); empty or missing means not stated. */
  shippingRegions?: string[];
  brand?: string;
  /** Out-of-stock items can be pre-ordered (XIXLV on the official Marketplace only). */
  allowPreorder?: boolean;
  /** Promoted by a running ad campaign: listed ahead of other products and labelled "Sponsored". */
  sponsored?: boolean;
  /** Its campaign also puts it first in the home page's featured products. */
  sponsoredFeatured?: boolean;
  createdAt: string;
  variations?: ProductVariation[];
  productType?: string;
  listingType?: ListingType;
  leaseAssetId?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  image: string;
  subcategories?: { id: string; name: string; slug: string }[];
}

export interface CartItem {
  productId: string;
  /** Added while out of stock; paid now, shipped when restocked. */
  preorder?: boolean;
  name: string;
  price: number;
  image: string;
  quantity: number;
  variationId?: string;
  variationAttributes?: Record<string, string>;
  productType?: string;
}

export interface Cart {
  items: CartItem[];
  subtotal: number;
}

export interface Address {
  id: string;
  name: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}
