/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  output: "standalone",
  experimental: {
    agentUpgrade: "security"
  }
};

export default nextConfig;
