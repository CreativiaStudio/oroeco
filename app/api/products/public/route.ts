import { NextResponse } from "next/server";
import { getLiveAllApprovedProducts } from "@/lib/liveCatalog";

export const dynamic = "force-dynamic";

export async function GET() {
  const products = await getLiveAllApprovedProducts();
  return NextResponse.json(
    { products },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
