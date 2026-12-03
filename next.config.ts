import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Fotos de productos en Supabase: se achican al tamaño en que se ven
    // (una tarjeta no descarga la foto original de 2 MB)
    remotePatterns: [
      { protocol: "https", hostname: "ufrfpxpdbxqdmjuzkhgw.supabase.co", pathname: "/storage/v1/object/public/**" },
    ],
    // Cada foto subida tiene nombre único: se puede guardar un mes
    minimumCacheTTL: 2678400,
  },
};

export default nextConfig;
