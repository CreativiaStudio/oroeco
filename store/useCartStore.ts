"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DECEMBER_PICKUP_ONLY } from "@/lib/brandPolicy";
import { getCartItemKey } from "@/lib/variants";
import type { CartItem, Product, ProductVariant } from "@/types/product";

/** Soglia di spedizione gratuita (euro). */
export const FREE_SHIPPING_THRESHOLD = 150;
/** Costo di spedizione sotto soglia (euro). */
export const SHIPPING_COST = 9.9;

function matchesCartKey(item: CartItem, itemKey: string): boolean {
  if (getCartItemKey(item.product.id, item.variantId) === itemKey) return true;
  // Retrocompatibilità con eventuali chiavi legacy basate solo su product.id
  return !item.variantId && item.product.id === itemKey;
}

interface CartState {
  items: CartItem[];
  isOpen: boolean;
  /** Apre il drawer del carrello. */
  openCart: () => void;
  /** Chiude il drawer del carrello. */
  closeCart: () => void;
  toggleCart: () => void;
  /** Aggiunge un prodotto (o incrementa la quantità). */
  addItem: (product: Product, quantity?: number, variant?: ProductVariant) => void;
  /** Rimuove completamente una riga (per chiave prodotto+variante o productId). */
  removeItem: (itemKey: string) => void;
  /** Incrementa la quantità di una riga. */
  increment: (itemKey: string) => void;
  /** Decrementa la quantità (rimuove la riga a zero). */
  decrement: (itemKey: string) => void;
  /** Svuota il carrello. */
  clearCart: () => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      isOpen: false,

      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),

      addItem: (product, quantity = 1, variant) =>
        set((state) => {
          const targetKey = getCartItemKey(product.id, variant?.id);
          const existing = state.items.find((item) => matchesCartKey(item, targetKey));
          if (existing) {
            return {
              isOpen: true,
              items: state.items.map((item) =>
                matchesCartKey(item, targetKey)
                  ? { ...item, quantity: item.quantity + quantity }
                  : item,
              ),
            };
          }
          const newItem: CartItem = {
            product,
            quantity,
            ...(variant
              ? {
                  variantId: variant.id,
                  variantLabel: variant.label,
                  variantImage: variant.image,
                }
              : {}),
          };
          return {
            isOpen: true,
            items: [...state.items, newItem],
          };
        }),

      removeItem: (itemKey) =>
        set((state) => ({
          items: state.items.filter((item) => !matchesCartKey(item, itemKey)),
        })),

      increment: (itemKey) =>
        set((state) => ({
          items: state.items.map((item) =>
            matchesCartKey(item, itemKey)
              ? { ...item, quantity: item.quantity + 1 }
              : item,
          ),
        })),

      decrement: (itemKey) =>
        set((state) => ({
          items: state.items.flatMap((item) => {
            if (!matchesCartKey(item, itemKey)) return [item];
            if (item.quantity <= 1) return [];
            return [{ ...item, quantity: item.quantity - 1 }];
          }),
        })),

      clearCart: () => set({ items: [] }),
    }),
    {
      name: "oroeco-cart",
      partialize: (state) => ({ items: state.items }),
    },
  ),
);

/* ----------------------------- Selettori ----------------------------- */

export const selectTotalItems = (state: CartState): number =>
  state.items.reduce((total, item) => total + item.quantity, 0);

export const selectSubtotal = (state: CartState): number =>
  state.items.reduce(
    (total, item) => total + item.product.price * item.quantity,
    0,
  );

export interface CartTotals {
  itemCount: number;
  subtotal: number;
  shipping: number;
  total: number;
  freeShipping: boolean;
  remainingForFreeShipping: number;
  progress: number;
}

/** Calcola i totali del carrello a partire dalle righe. */
export function calculateTotals(items: CartItem[]): CartTotals {
  const subtotal = items.reduce(
    (total, item) => total + item.product.price * item.quantity,
    0,
  );
  const itemCount = items.reduce((total, item) => total + item.quantity, 0);
  const freeShipping =
    DECEMBER_PICKUP_ONLY || subtotal >= FREE_SHIPPING_THRESHOLD || subtotal === 0;
  const shipping = freeShipping ? 0 : SHIPPING_COST;
  const remainingForFreeShipping = freeShipping
    ? 0
    : Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);
  const progress = freeShipping
    ? 100
    : Math.min(100, (subtotal / FREE_SHIPPING_THRESHOLD) * 100);

  return {
    itemCount,
    subtotal,
    shipping,
    total: subtotal + shipping,
    freeShipping,
    remainingForFreeShipping,
    progress,
  };
}

/** Selettore memoizzabile dei totali. */
export const selectTotals = (state: CartState): CartTotals =>
  calculateTotals(state.items);
