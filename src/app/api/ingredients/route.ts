// src/app/api/ingredients/route.ts
import { NextResponse } from "next/server";
import { IngredientType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// BARIS AJAIB: Memaksa Next.js selalu mengambil data terbaru dari database (Anti-Cache)
export const dynamic = "force-dynamic"; 

const VALID_INGREDIENT_TYPES = new Set<string>(Object.values(IngredientType));

// 1. Mengambil data bahan (GET) — mendukung paginasi server-side saat ?page= atau ?limit= diberikan
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const isPaginated = searchParams.has("page") || searchParams.has("limit");

    // Pertahankan respons array penuh untuk pemanggil lama (create, edit, reportbahan)
    if (!isPaginated) {
      const ingredients = await prisma.ingredientDictionary.findMany({
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json(ingredients, { status: 200 });
    }

    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(searchParams.get("limit") || "10", 10) || 10));
    const search = (searchParams.get("search") || "").trim();
    const verified = searchParams.get("verified") || "ALL";
    const category = searchParams.get("category") || "ALL";
    const sort = searchParams.get("sort") || "NEWEST";

    const where: Prisma.IngredientDictionaryWhereInput = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { aliases: { contains: search, mode: "insensitive" } },
      ];
    }

    if (verified === "VERIFIED") {
      where.isVerified = true;
    } else if (verified === "UNVERIFIED") {
      where.isVerified = false;
    }

    if (category === "HERO") {
      where.isKeyActive = true;
    } else if (category !== "ALL" && VALID_INGREDIENT_TYPES.has(category)) {
      where.isKeyActive = false;
      where.type = category as IngredientType;
    }

    let orderBy: Prisma.IngredientDictionaryOrderByWithRelationInput = { createdAt: "desc" };
    if (sort === "OLDEST") orderBy = { createdAt: "asc" };
    else if (sort === "A_Z") orderBy = { name: "asc" };
    else if (sort === "Z_A") orderBy = { name: "desc" };

    const hasFilter = Object.keys(where).length > 0;
    const [totalCount, verifiedCount, maybeFilteredCount] = await Promise.all([
      prisma.ingredientDictionary.count(),
      prisma.ingredientDictionary.count({ where: { isVerified: true } }),
      hasFilter ? prisma.ingredientDictionary.count({ where }) : Promise.resolve(null),
    ]);

    const filteredCount = maybeFilteredCount ?? totalCount;
    const totalPages = Math.max(1, Math.ceil(filteredCount / limit));
    const safePage = Math.min(page, totalPages);

    const items =
      filteredCount === 0
        ? []
        : await prisma.ingredientDictionary.findMany({
            where,
            orderBy,
            skip: (safePage - 1) * limit,
            take: limit,
            select: {
              id: true,
              name: true,
              aliases: true,
              type: true,
              functionalCategory: true,
              isKeyActive: true,
              isVerified: true,
              aiContext: true,
            },
          });

    const data = items.map(({ aiContext, ...rest }) => ({
      ...rest,
      hasAiContext: Boolean(aiContext),
    }));

    return NextResponse.json(
      {
        data,
        pagination: {
          page: safePage,
          limit,
          totalItems: filteredCount,
          totalPages,
        },
        stats: {
          total: totalCount,
          verified: verifiedCount,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("GET Ingredients Error:", message);
    return NextResponse.json({ message: "Gagal mengambil data bahan" }, { status: 500 });
  }
}

// 2. Menambah bahan baru (POST)
export async function POST(req: Request) {
  try {
    const body = await req.json();
    
    // Menangkap variabel baru dari form Admin (TERMASUK aiContext)
    const { 
      name, aliases, type, functionalCategory, benefits, warnings, comedogenicRating, 
      safeForPregnancy, safeForSensitive, 
      isKeyActive, strengthLevel, blacklistedSkinTypes, blacklistReason, targetFocus, blacklistPenalty,
      aiContext // <-- VARIABEL BARU
    } = body;

    // Cek jika nama kosong
    if (!name || name.trim() === "") {
      return NextResponse.json({ message: "Nama bahan tidak boleh kosong." }, { status: 400 });
    }

    // Proses pembuatan data di Prisma dengan kolom baru
    const newIngredient = await prisma.ingredientDictionary.create({
      data: {
        name: name.toLowerCase().trim(),
        aliases: aliases ? aliases.toLowerCase().trim() : null,
        type: type || "BASIC",
        functionalCategory: functionalCategory || "UMUM",
        benefits: benefits || "",
        warnings: warnings || null,
        comedogenicRating: Number(comedogenicRating) || 0,
        safeForPregnancy: Boolean(safeForPregnancy),
        safeForSensitive: Boolean(safeForSensitive),
        
        // --- DATA ARSITEKTUR V3 ---
        isKeyActive: Boolean(isKeyActive),
        strengthLevel: Number(strengthLevel) || 1,
        blacklistedSkinTypes: blacklistedSkinTypes || null,
        blacklistReason: blacklistReason || null,
        blacklistPenalty: blacklistPenalty !== undefined ? blacklistPenalty : null,
        targetFocus: targetFocus || null,
        aiContext: aiContext || null, // <-- SIMPAN KE DATABASE
      },
    });

    // Bersihkan seluruh cache AI-Hybrid karena kamus bahan berubah
    await prisma.aiHybridCache.deleteMany({});
    console.log("[Invalidasi Cache] Seluruh cache AI-Hybrid dikosongkan karena penambahan bahan baru.");

    return NextResponse.json(newIngredient, { status: 201 });
  } catch (error: unknown) {
    console.error("POST Ingredient Error Detail:", error);

    // Mencegah duplikasi nama bahan
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ message: "Bahan dengan nama ini sudah ada di kamus." }, { status: 400 });
    }

    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ message: `Gagal menyimpan: ${message}` }, { status: 500 });
  }
}