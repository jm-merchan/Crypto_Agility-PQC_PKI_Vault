/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // node-vault se carga en tiempo de ejecución, sin empaquetar.
  serverExternalPackages: ["node-vault"],
};
export default nextConfig;
