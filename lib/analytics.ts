"use client";

import { getAttribution } from "@/lib/attribution";
import { getStoredConsent, getVisitorId } from "@/lib/consent";
import type { Product } from "@/types/product";

interface EcommerceItem {
  item_id: string;
  item_name: string;
  item_brand: string;
  item_category: string;
  price: number;
  quantity?: number;
}

function createEventId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function mapProductToItem(product: Product, quantity = 1): EcommerceItem {
  return {
    item_id: product.sku || product.id,
    item_name: product.name,
    item_brand: product.brand,
    item_category: product.category,
    price: product.price,
    quantity,
  };
}

/** Invia evento a dataLayer (GA4 / GTM) con event_id e canale traffico nel rispetto del Consent Mode v2 */
function pushToDataLayer(
  event: string,
  payload: Record<string, unknown>,
  explicitEventId?: string,
): string {
  const eventId = explicitEventId || createEventId(event);
  if (typeof window === "undefined") return eventId;

  const w = window as unknown as { dataLayer?: Record<string, unknown>[] };
  w.dataLayer = w.dataLayer || [];
  const attr = getAttribution();

  // Reset ecommerce object to prevent contamination between ecommerce events
  if ("ecommerce" in payload) {
    w.dataLayer.push({ ecommerce: null });
  }

  w.dataLayer.push({
    event,
    event_id: eventId,
    ...(attr?.traffic_channel ? { traffic_channel: attr.traffic_channel } : {}),
    ...payload,
  });

  return eventId;
}

/** Invia evento al nostro endpoint di tracking server-side / CAPI in background */
async function sendServerEvent(
  eventName: string,
  payload: Record<string, unknown>,
  eventId?: string,
) {
  if (typeof window === "undefined") return;
  try {
    const consent = getStoredConsent();
    const visitorId = getVisitorId();
    const attribution = getAttribution();

    const body = JSON.stringify({
      eventName,
      eventId: eventId || createEventId(eventName),
      visitorId,
      consentId: consent?.consentId || null,
      consentCategories: consent?.categories || null,
      attribution,
      payload,
      timestamp: new Date().toISOString(),
      url: window.location.href,
      referrer: document.referrer,
    });

    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon("/api/tracking/event", blob);
    } else {
      fetch("/api/tracking/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Silent fail to avoid disrupting user experience
  }
}

/** Traccia visualizzazione lista prodotti (Catalog / Collection) */
export function trackViewItemList(items: Product[], listName = "Catalog") {
  const ecommerceItems = items.slice(0, 20).map((p, idx) => ({
    ...mapProductToItem(p),
    index: idx + 1,
    item_list_name: listName,
  }));

  const eventId = pushToDataLayer("view_item_list", {
    ecommerce: {
      item_list_name: listName,
      items: ecommerceItems,
    },
  });

  sendServerEvent(
    "view_item_list",
    {
      listName,
      itemCount: items.length,
    },
    eventId,
  );
}

/** Traccia visualizzazione scheda prodotto (PDP) */
export function trackViewItem(product: Product) {
  const item = mapProductToItem(product);

  const eventId = pushToDataLayer("view_item", {
    ecommerce: {
      currency: "EUR",
      value: product.price,
      items: [item],
    },
  });

  sendServerEvent(
    "view_item",
    {
      product: item,
    },
    eventId,
  );
}

/** Traccia aggiunta al carrello */
export function trackAddToCart(product: Product, quantity = 1) {
  const item = mapProductToItem(product, quantity);

  const eventId = pushToDataLayer("add_to_cart", {
    ecommerce: {
      currency: "EUR",
      value: product.price * quantity,
      items: [item],
    },
  });

  sendServerEvent(
    "add_to_cart",
    {
      product: item,
      quantity,
      totalValue: product.price * quantity,
    },
    eventId,
  );
}

/** Traccia rimozione dal carrello */
export function trackRemoveFromCart(product: Product, quantity = 1) {
  const item = mapProductToItem(product, quantity);

  const eventId = pushToDataLayer("remove_from_cart", {
    ecommerce: {
      currency: "EUR",
      value: product.price * quantity,
      items: [item],
    },
  });

  sendServerEvent(
    "remove_from_cart",
    {
      product: item,
      quantity,
    },
    eventId,
  );
}

/** Traccia inizio checkout */
export function trackBeginCheckout(
  items: Array<{ product: Product; quantity: number }>,
  totalValue: number,
) {
  const ecommerceItems = items.map(({ product, quantity }) =>
    mapProductToItem(product, quantity),
  );

  const eventId = pushToDataLayer("begin_checkout", {
    ecommerce: {
      currency: "EUR",
      value: totalValue,
      items: ecommerceItems,
    },
  });

  sendServerEvent(
    "begin_checkout",
    {
      items: ecommerceItems,
      value: totalValue,
    },
    eventId,
  );
}

/** Traccia acquisto completato (con event_id deterministico purchase_<orderId>) */
export function trackPurchase(order: {
  orderId: string;
  total: number;
  tax?: number;
  shipping?: number;
  items: Array<{ product: Product; quantity: number }>;
}) {
  const ecommerceItems = order.items.map(({ product, quantity }) =>
    mapProductToItem(product, quantity),
  );
  const eventId = `purchase_${order.orderId}`;

  pushToDataLayer(
    "purchase",
    {
      ecommerce: {
        transaction_id: order.orderId,
        value: order.total,
        tax: order.tax || 0,
        shipping: order.shipping || 0,
        currency: "EUR",
        items: ecommerceItems,
      },
    },
    eventId,
  );

  sendServerEvent(
    "purchase",
    {
      orderId: order.orderId,
      total: order.total,
      items: ecommerceItems,
    },
    eventId,
  );
}

/** Traccia acquisto completato dai dati sessione Stripe su /checkout/success */
export function trackPurchaseFromSession(order: {
  orderId: string;
  total: number;
  items: Array<{ description: string | null; quantity: number; amountTotal: number }>;
}) {
  const ecommerceItems = order.items.map((li, idx) => {
    const qty = Math.max(1, li.quantity || 1);
    return {
      item_id: `${order.orderId}_${idx + 1}`,
      item_name: li.description || "Gioiello ORO&CO",
      item_brand: "ORO&CO",
      item_category: "gioielleria",
      price: Number((li.amountTotal / qty).toFixed(2)),
      quantity: qty,
    };
  });
  const eventId = `purchase_${order.orderId}`;

  pushToDataLayer(
    "purchase",
    {
      ecommerce: {
        transaction_id: order.orderId,
        value: order.total,
        tax: 0,
        shipping: 0,
        currency: "EUR",
        items: ecommerceItems,
      },
    },
    eventId,
  );

  sendServerEvent(
    "purchase",
    {
      orderId: order.orderId,
      total: order.total,
      items: ecommerceItems,
    },
    eventId,
  );
}

/** Traccia generazione lead (prenotazione appuntamento in gioielleria o richiesta dedicata) */
export function trackGenerateLead(params: {
  leadType: string;
  service?: string;
  brand?: string;
  bookingId?: string;
}) {
  const explicitId = params.bookingId ? `lead_${params.bookingId}` : undefined;
  const eventId = pushToDataLayer(
    "generate_lead",
    {
      lead_type: params.leadType,
      service_name: params.service || undefined,
      brand_name: params.brand || undefined,
      booking_id: params.bookingId || undefined,
    },
    explicitId,
  );

  sendServerEvent("generate_lead", params, eventId);
}

/** Traccia click su WhatsApp o Telefono */
export function trackContact(method: "whatsapp" | "phone", href?: string) {
  const eventId = pushToDataLayer("contact", {
    contact_method: method,
    contact_href: href || undefined,
  });

  sendServerEvent("contact", { method, href }, eventId);
}
