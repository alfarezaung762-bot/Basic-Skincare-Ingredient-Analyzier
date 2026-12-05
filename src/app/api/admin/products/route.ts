// src/app/api/admin/products/route.ts
import { NextResponse } from "next/server";
import { Prisma, ProductType } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Mencegah Next.js melakukan cache agar tabel admin selalu menampilkan data terbaru
export const dynamic = "force-dynamic";

const VALID_PRODUCT_TYPES = new Set<string>(Object.values(ProductType));

// ========================================================
// 1. POST: Menyimpan data produk baru ke Katalog
// ========================================================
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      namaProduk,
      tipeProduk,
      gambarUrl,
      tautanAfiliasi,
      komposisiAsli,
      fokusProduk,
      isPinKreator,
      masalahKulitPin,
      catatanKreator,
      targetSkinTypes,
      tagKhusus,
    } = body;

    if (!namaProduk || !tipeProduk || !komposisiAsli) {
      return NextResponse.json(
        { message: "Data produk tidak lengkap (Nama, Tipe, dan Komposisi wajib diisi)" },
        { status: 400 }
      );
    }

    const newProduct = await prisma.productCatalog.create({
      data: {
        namaProduk,
        tipeProduk,
        gambarUrl: gambarUrl || "",
        tautanAfiliasi: tautanAfiliasi || "",
        komposisiAsli,
        fokusProduk: fokusProduk || "",
        isPinKreator: isPinKreator || false,
        masalahKulitPin: masalahKulitPin || null,
        catatanKreator: catatanKreator || null,
        targetSkinTypes: targetSkinTypes || null,
        tagKhusus: tagKhusus || null,
      },
    });

    return NextResponse.json(
      { message: "Produk berhasil ditambahkan ke katalog", data: newProduct },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("POST Product Error:", message);
    return NextResponse.json({ message: "Gagal menyimpan produk ke sistem" }, { status: 500 });
  }
}

// ========================================================
// 2. GET: Mengambil daftar produk untuk Dasbor Admin
// Mendukung paginasi server-side (?page=&limit=&search=&category=&skinType=&sort=)
// ========================================================
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const isPaginated = searchParams.has("page") || searchParams.has("limit");

    // Pertahankan respons array penuh untuk pemanggil lama (create, edit)
    if (!isPaginated) {
      const products = await prisma.productCatalog.findMany({
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json(products, { status: 200 });
    }

    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(searchParams.get("limit") || "10", 10) || 10)
    );
    const search = (searchParams.get("search") || "").trim();
    const category = searchParams.get("category") || "ALL";
    const skinType = (searchParams.get("skinType") || "ALL").trim();
    const sort = searchParams.get("sort") || "NEWEST";

    const where: Prisma.ProductCatalogWhereInput = {};

    if (search) {
      where.OR = [
        { namaProduk: { contains: search, mode: "insensitive" } },
        { fokusProduk: { contains: search, mode: "insensitive" } },
        { tagKhusus: { contains: search, mode: "insensitive" } },
      ];
    }

    if (category !== "ALL" && VALID_PRODUCT_TYPES.has(category)) {
      where.tipeProduk = category as ProductType;
    }

    if (skinType && skinType !== "ALL") {
      where.targetSkinTypes = { contains: skinType, mode: "insensitive" };
    }

    let orderBy: Prisma.ProductCatalogOrderByWithRelationInput[] = [{ createdAt: "desc" }];
    if (sort === "OLDEST") orderBy = [{ createdAt: "asc" }];
    else if (sort === "A_Z") orderBy = [{ namaProduk: "asc" }];
    else if (sort === "Z_A") orderBy = [{ namaProduk: "desc" }];
    else if (sort === "PINNED") orderBy = [{ isPinKreator: "desc" }, { createdAt: "desc" }];

    const hasFilter = Object.keys(where).length > 0;
    const [totalCount, maybeFilteredCount] = await Promise.all([
      prisma.productCatalog.count(),
      hasFilter ? prisma.productCatalog.count({ where }) : Promise.resolve(null),
    ]);

    const filteredCount = maybeFilteredCount ?? totalCount;
    const totalPages = Math.max(1, Math.ceil(filteredCount / limit));
    const safePage = Math.min(page, totalPages);

    const data =
      filteredCount === 0
        ? []
        : await prisma.productCatalog.findMany({
            where,
            orderBy,
            skip: (safePage - 1) * limit,
            take: limit,
            select: {
              id: true,
              namaProduk: true,
              tipeProduk: true,
              gambarUrl: true,
              tautanAfiliasi: true,
              fokusProduk: true,
              isPinKreator: true,
              targetSkinTypes: true,
              tagKhusus: true,
            },
          });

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
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("GET Products Error:", message);
    return NextResponse.json({ message: "Gagal mengambil data produk" }, { status: 500 });
  }
}

// ========================================================
// 3. DELETE: Menghapus produk dari Katalog
// ========================================================
export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ message: "ID produk tidak ditemukan" }, { status: 400 });
    }

    await prisma.productCatalog.delete({
      where: { id },
    });

    return NextResponse.json({ message: "Produk berhasil dihapus dari katalog" }, { status: 200 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("DELETE Product Error:", message);
    return NextResponse.json({ message: "Gagal menghapus produk" }, { status: 500 });
  }
}

// ========================================================
// 4. PUT: Memperbarui data produk yang sudah ada di Katalog
// ========================================================
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const {
      id,
      namaProduk,
      tipeProduk,
      gambarUrl,
      tautanAfiliasi,
      komposisiAsli,
      fokusProduk,
      isPinKreator,
      masalahKulitPin,
      catatanKreator,
      targetSkinTypes,
      tagKhusus,
    } = body;

    if (!id) {
      return NextResponse.json(
        { message: "Identitas (ID) produk tidak ditemukan." },
        { status: 400 }
      );
    }

    const updatedProduct = await prisma.productCatalog.update({
      where: { id },
      data: {
        namaProduk,
        tipeProduk,
        gambarUrl: gambarUrl || "",
        tautanAfiliasi: tautanAfiliasi || "",
        komposisiAsli,
        fokusProduk: fokusProduk || "",
        isPinKreator: isPinKreator || false,
        masalahKulitPin: masalahKulitPin || null,
        catatanKreator: catatanKreator || null,
        targetSkinTypes: targetSkinTypes || null,
        tagKhusus: tagKhusus || null,
      },
    });

    return NextResponse.json(
      { message: "Perubahan data produk berhasil disimpan.", data: updatedProduct },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("PUT Product Error:", message);
    return NextResponse.json(
      { message: "Gagal memperbarui data produk di sistem." },
      { status: 500 }
    );
  }
}
