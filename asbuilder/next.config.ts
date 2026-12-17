import type { NextConfig } from "next";
const isDev = process.env.NODE_ENV === "development";

// Nonce'suz CSP: sayfalar statik/CDN'de kalsın. Next'in inline hydration script'leri için script-src 'unsafe-inline' şart
// (SRI/hash tabanlı seçenek deneysel). Her şey 'self'; harici kaynak yok.
// "/" statik asset olarak gidiyor (scripts/static-home.mjs): bu başlıkları değiştirince public/_headers'taki "/" bloğunu da güncelle.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "frame-src https://challenges.cloudflare.com",
  `connect-src 'self' https://challenges.cloudflare.com${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const config: NextConfig = {
  basePath: "/asbuilder", output: "standalone",
  distDir: process.env.NEXT_DIST_DIR || ".next", // dev sunucusunun .next'ini bozmadan yerel build için
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
      // sabit görseller/sözlükler: dosya adı hash'siz, o yüzden 1 gün tarayıcı + CDN önbelleği (tekrar ziyarette transfer yok);
      // içerik değişirse kullanıcı en geç 1 gün sonra görür, bu sürede eskisini gösterirken arka planda yeniler
      { source: "/:file(ikonlar.webp|bg.webp|logo.webp)",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      { source: "/talents/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      { source: "/i18n/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }],
      },
      // admin panel: never cached, never indexed, no referrer
      { source: "/moderation",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      { source: "/api/moderation/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};
export default config;
