if (process.env.VERCEL === "1" && (
  process.env.VERCEL_ENV !== "preview" ||
  process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== "https://tkswrhckmmdicekasxsw.supabase.co" ||
  !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  !process.env.SUPABASE_SERVICE_ROLE_KEY
)) {
  throw new Error("Deploy this branch as a Preview with the dedicated quotation test Supabase configuration.");
}
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,

  // ✅ static export 금지 (ERP는 SSR/Route Handler 사용)
  output: "standalone",

  images: {
    domains: ["localhost", "cdn.jm-i.com"],
  },

  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

module.exports = nextConfig;
